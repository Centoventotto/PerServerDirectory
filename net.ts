/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import * as DataStore from "@api/DataStore";
import { fetchUserProfile } from "@utils/discord";
import { Logger } from "@utils/Logger";
import { sleep } from "@utils/misc";
import type { Guild, UserProfile } from "@vencord/discord-types";
import { Constants, FluxDispatcher, lodash, PermissionsBits, PermissionStore, RestAPI, UserProfileStore, UserStore } from "@webpack/common";

import { settings } from "./settings";

export const logger = new Logger("ServerDirectory");

const SILENT_KEY = "ServerDirectory_silent";
const PROFILE_KEY = "ServerDirectory_profiles";

/** Message count per user, -1 means "has written, exact count unknown". */
type SilentCache = Record<string, Record<string, number>>;

export interface CachedProfile {
    /** Premium type, 0 when the user has no Nitro, -1 when Discord refused to share the profile. */
    p: number;
    /** Profile badge ids. */
    b: string[];
}

export interface BadgeAsset {
    icon: string;
    description: string;
}

export interface JoinInfo {
    inviterId?: string;
    code?: string;
    source?: number;
}

export interface Control {
    cancelled: boolean;
}

export type Progress = (done: number, total: number) => void;

interface HttpFailure {
    status?: number;
    body?: { retry_after?: number; };
}

interface RawMember {
    user: { id: string; };
    joined_at: string;
}

interface MemberSearchPage {
    members: {
        member: RawMember;
        inviter_id?: string | null;
        source_invite_code?: string | null;
        join_source_type?: number | null;
    }[];
    total_result_count: number;
}

interface MessageSearchPage {
    total_results: number;
    messages: { author: { id: string; }; }[][];
}

let silent: SilentCache = {};
let profiles: Record<string, CachedProfile> = {};
let badgeAssets: Record<string, BadgeAsset> = {};
let debouncedSave: ReturnType<typeof lodash.debounce> | undefined;

/** Who invited a member and how they joined. Only moderators get this from Discord, so it lives for the session. */
export const joinInfo = new Map<string, JoinInfo>();

export async function loadCaches() {
    const [storedSilent, storedProfiles] = await DataStore.getMany([SILENT_KEY, PROFILE_KEY]);
    silent = storedSilent ?? {};
    profiles = storedProfiles?.users ?? {};
    badgeAssets = storedProfiles?.badges ?? {};
}

function save() {
    debouncedSave ??= lodash.debounce(() => DataStore.setMany([
        [SILENT_KEY, silent],
        [PROFILE_KEY, { users: profiles, badges: badgeAssets }]
    ]).catch(e => logger.error("Failed to save scan results", e)), 2000);
    debouncedSave();
}

export function flushSave() {
    debouncedSave?.flush();
}

export const getSilent = (guildId: string): Record<string, number> | undefined => silent[guildId];
export const getCachedProfile = (userId: string): CachedProfile | undefined => profiles[userId];
export const getBadgeAsset = (badgeId: string): BadgeAsset | undefined => badgeAssets[badgeId];
export const getKnownBadgeIds = () => Object.keys(badgeAssets);

export function resetSilent(guildId: string) {
    delete silent[guildId];
    save();
}

export function markActive(guildId: string, userId: string) {
    const known = silent[guildId];
    if (known?.[userId] !== 0) return;
    known[userId] = -1;
    save();
}

function failure(e: unknown): HttpFailure {
    return typeof e === "object" && e !== null ? e as HttpFailure : {};
}

/** Waits out "still indexing" (202) and rate limit (429) answers, returns null when cancelled. */
async function withRetry<T>(run: () => Promise<{ status: number; body: T; }>, ctl: Control): Promise<T | null> {
    for (let attempt = 0; attempt < 10; attempt++) {
        if (ctl.cancelled) return null;
        try {
            const res = await run();
            if (res.status !== 202) return res.body;
            await sleep((failure(res).body?.retry_after ?? 5) * 1000);
        } catch (e) {
            const { status, body } = failure(e);
            if (status !== 429) throw e;
            await sleep((body?.retry_after ?? 5) * 1000);
        }
    }
    if (ctl.cancelled) return null;
    throw new Error("Discord kept asking to wait, try again later.");
}

const MEMBER_SEARCH_PERMS = ["ADMINISTRATOR", "MANAGE_GUILD", "BAN_MEMBERS", "KICK_MEMBERS", "MODERATE_MEMBERS", "MANAGE_ROLES", "MANAGE_NICKNAMES"] as const;

/** Same permissions Discord asks for before showing the Members page of a server. */
export function canLoadAllMembers(guild: Guild) {
    return MEMBER_SEARCH_PERMS.some(perm => PermissionStore.can(PermissionsBits[perm], guild));
}

export async function loadAllMembers(guildId: string, ctl: Control, onProgress: Progress) {
    const seen = new Set<string>();
    let limit = 1000;
    let after: { guild_joined_at: number; user_id: string; } | undefined;

    while (!ctl.cancelled) {
        let page: MemberSearchPage | null;
        try {
            page = await withRetry<MemberSearchPage>(() => RestAPI.post({
                url: Constants.Endpoints.GUILD_MEMBER_SEARCH(guildId),
                body: { limit, after, or_query: {}, and_query: {} }
            }), ctl);
        } catch (e) {
            if (failure(e).status !== 400 || limit === 250) throw e;
            limit = 250;
            continue;
        }
        if (!page) return;

        const fresh = page.members.filter(({ member }) => !seen.has(member.user.id));
        if (!fresh.length) return;

        for (const { member, inviter_id, source_invite_code, join_source_type } of fresh) {
            seen.add(member.user.id);
            joinInfo.set(`${guildId}-${member.user.id}`, {
                inviterId: inviter_id ?? undefined,
                code: source_invite_code ?? undefined,
                source: join_source_type ?? undefined
            });
        }

        FluxDispatcher.dispatch({ type: "GUILD_MEMBERS_CHUNK_BATCH", chunks: [{ guildId, members: fresh.map(f => f.member) }] });
        onProgress(seen.size, page.total_result_count);
        if (seen.size >= page.total_result_count) return;

        const last = page.members[page.members.length - 1].member;
        after = { guild_joined_at: Date.parse(last.joined_at), user_id: last.user.id };
        await sleep(300);
    }
}

function searchAuthors(guildId: string, authorIds: string[], ctl: Control) {
    return withRetry<MessageSearchPage>(() => RestAPI.get({
        url: Constants.Endpoints.SEARCH_GUILD(guildId),
        query: { author_id: authorIds, include_nsfw: true }
    }), ctl);
}

/**
 * Checks that the search really ORs several authors together before trusting group results.
 * Uses your own messages as the reference, so it only proves something if you wrote in the server.
 */
async function groupSearchWorks(guildId: string, queue: string[], ctl: Control) {
    if (queue.length < 2) return true;
    const selfId = UserStore.getCurrentUser().id;
    const own = await searchAuthors(guildId, [selfId], ctl);
    if (!own?.total_results) return true;

    await sleep(settings.store.searchDelay);
    const mixed = await searchAuthors(guildId, [queue[0], selfId, queue[1]], ctl);
    return (mixed?.total_results ?? 0) >= own.total_results;
}

/**
 * Finds who never wrote with as few searches as possible: a group of authors with zero results is silent as a whole,
 * otherwise everyone who shows up in the results has written and the rest of the group gets searched again.
 */
export async function scanSilent(guildId: string, userIds: string[], ctl: Control, onProgress: Progress) {
    const known = silent[guildId] ??= {};
    let queue = userIds.filter(id => known[id] === undefined);
    const total = queue.length;
    if (!total) return;

    let batch = await groupSearchWorks(guildId, queue, ctl) ? 25 : 1;
    if (batch === 1) logger.warn("Search ignored extra authors, scanning one member at a time.");

    while (queue.length && !ctl.cancelled) {
        await sleep(settings.store.searchDelay);
        const group = queue.slice(0, batch);

        let page: MessageSearchPage | null;
        try {
            page = await searchAuthors(guildId, group, ctl);
        } catch (e) {
            if (failure(e).status !== 400 || batch === 1) throw e;
            batch = Math.max(1, batch >> 1);
            continue;
        }
        if (!page) return;

        if (!page.total_results) {
            for (const id of group) known[id] = 0;
        } else if (group.length === 1) {
            known[group[0]] = page.total_results;
        } else {
            const authors = new Set(page.messages.flat().map(m => m.author.id));
            const writers = group.filter(id => authors.has(id));
            for (const id of writers) known[id] = -1;
            if (!writers.length) batch = Math.max(1, group.length >> 1);
        }

        queue = queue.filter(id => known[id] === undefined);
        save();
        onProgress(total - queue.length, total);
    }
}

function rememberProfile(userId: string, profile: UserProfile) {
    profiles[userId] = { p: profile.premiumType ?? 0, b: profile.badges.map(b => b.id) };
    for (const { id, icon, description } of profile.badges)
        badgeAssets[id] ??= { icon, description };
    save();
}

async function fetchProfile(userId: string, ctl: Control) {
    while (true) {
        try {
            return await fetchUserProfile(userId);
        } catch (e) {
            const { status, body } = failure(e);
            if (status !== 429 || ctl.cancelled) {
                FluxDispatcher.dispatch({ type: "USER_PROFILE_FETCH_FAILURE", userId });
                throw e;
            }
            await sleep((body?.retry_after ?? 10) * 1000);
        }
    }
}

export async function scanProfiles(userIds: string[], ctl: Control, onProgress: Progress) {
    const queue = userIds.filter(id => !profiles[id]);

    for (let i = 0; i < queue.length && !ctl.cancelled; i++) {
        const id = queue[i];
        let profile = UserProfileStore.getUserProfile(id);

        if (!profile) {
            try {
                profile = await fetchProfile(id, ctl);
            } catch (e) {
                if (ctl.cancelled) return;
                const { status } = failure(e);
                if (status === 403 || status === 404) {
                    profiles[id] = { p: -1, b: [] };
                    save();
                } else logger.warn(`Couldn't fetch the profile of ${id}`, e);
            }
            await sleep(settings.store.profileDelay);
        }

        if (profile) rememberProfile(id, profile);
        onProgress(i + 1, queue.length);
    }
}

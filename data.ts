/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import type { Channel, Guild, GuildMember, Role, User } from "@vencord/discord-types";
import { ChannelType, GuildMemberFlags, UserFlags } from "@vencord/discord-types/enums";
import { ChannelStore, GuildMemberStore, GuildRoleStore, PermissionsBits, UserProfileStore, UserStore, VoiceStateStore } from "@webpack/common";

import { getBadgeAsset, getCachedProfile, getSilent, JoinInfo, joinInfo } from "./net";

type PermName = keyof typeof PermissionsBits;

const MOD_PERMS: [PermName, string][] = [
    ["KICK_MEMBERS", "Kick"],
    ["BAN_MEMBERS", "Ban"],
    ["MODERATE_MEMBERS", "Timeout"],
    ["MANAGE_MESSAGES", "Manage Messages"],
    ["MANAGE_NICKNAMES", "Manage Nicknames"],
    ["MANAGE_THREADS", "Manage Threads"],
    ["MUTE_MEMBERS", "Voice Mute"],
    ["DEAFEN_MEMBERS", "Voice Deafen"],
    ["MOVE_MEMBERS", "Move Members"]
];

const OWNER_PERMS: [PermName, string][] = [
    ["MANAGE_GUILD", "Manage Server"],
    ["MANAGE_ROLES", "Manage Roles"],
    ["MANAGE_CHANNELS", "Manage Channels"],
    ["MANAGE_WEBHOOKS", "Manage Webhooks"]
];

const WRITABLE_CHANNELS = new Set<number>([
    ChannelType.GUILD_TEXT,
    ChannelType.GUILD_ANNOUNCEMENT,
    ChannelType.GUILD_FORUM,
    ChannelType.GUILD_MEDIA,
    ChannelType.GUILD_VOICE,
    ChannelType.GUILD_STAGE_VOICE
]);

const NITRO_NAMES: Record<number, string> = { 1: "Nitro Classic", 2: "Nitro", 3: "Nitro Basic" };

const QUARANTINE_FLAGS = GuildMemberFlags.AUTOMOD_QUARANTINED_USERNAME_OR_GUILD_NICKNAME | GuildMemberFlags.AUTOMOD_QUARANTINED_BIO | GuildMemberFlags.AUTOMOD_QUARANTINED_SERVER_TAG;

const badgeIcon = (hash: string) => `https://cdn.discordapp.com/badge-icons/${hash}.png`;

/** Badges Discord exposes through public flags, so they work without fetching profiles. */
const FLAG_BADGES: [UserFlags, string][] = [
    [UserFlags.STAFF, "staff"],
    [UserFlags.PARTNER, "partner"],
    [UserFlags.CERTIFIED_MODERATOR, "certified_moderator"],
    [UserFlags.HYPESQUAD, "hypesquad"],
    [UserFlags.HYPESQUAD_ONLINE_HOUSE_1, "hypesquad_house_1"],
    [UserFlags.HYPESQUAD_ONLINE_HOUSE_2, "hypesquad_house_2"],
    [UserFlags.HYPESQUAD_ONLINE_HOUSE_3, "hypesquad_house_3"],
    [UserFlags.BUG_HUNTER_LEVEL_1, "bug_hunter_level_1"],
    [UserFlags.BUG_HUNTER_LEVEL_2, "bug_hunter_level_2"],
    [UserFlags.ACTIVE_DEVELOPER, "active_developer"],
    [UserFlags.VERIFIED_DEVELOPER, "verified_developer"],
    [UserFlags.PREMIUM_EARLY_SUPPORTER, "early_supporter"]
];

const KNOWN_BADGES: Record<string, [label: string, hash: string]> = {
    staff: ["Discord Staff", "5e74e9b61934fc1f67c65515d1f7e60d"],
    partner: ["Partnered Server Owner", "3f9748e53446a137a052f3454e2de41e"],
    certified_moderator: ["Moderator Programs Alumni", "fee1624003e2fee35cb398e125dc479b"],
    hypesquad: ["HypeSquad Events", "bf01d1073931f921909045f3a39fd264"],
    hypesquad_house_1: ["HypeSquad Bravery", "8a88d63823d8a71cd5e390baa45efa02"],
    hypesquad_house_2: ["HypeSquad Brilliance", "011940fd013da3f7fb926e4a1cd2e618"],
    hypesquad_house_3: ["HypeSquad Balance", "3aa41de486fa12454c3761e8e223442e"],
    bug_hunter_level_1: ["Bug Hunter", "2717692c7dca7289b35297368a940dd0"],
    bug_hunter_level_2: ["Golden Bug Hunter", "848f79194d4be5ff5f81505cbd0ce1e6"],
    active_developer: ["Active Developer", "6bdc42827a38498929a4920da12695d9"],
    verified_developer: ["Early Verified Bot Developer", "6df5892e0f35b051f8b61eace34f4967"],
    early_supporter: ["Early Supporter", "7060786766c9c840eb3019e725d2b358"],
    premium: ["Nitro", "2ba85e8026a8614b640c2837bcdfe21b"]
};

const TENURE_NAMES: Record<string, string> = {
    1: "Bronze", 3: "Silver", 6: "Gold", 12: "Platinum", 24: "Diamond", 36: "Emerald", 60: "Ruby", 72: "Opal"
};

const PROFILE_BADGE_NAMES: Record<string, string> = {
    legacy_username: "Originally Known As",
    quest_completed: "Quest",
    orb_profile_badge: "Orbs",
    bot_commands: "Supports Commands",
    automod: "Uses AutoMod",
    application_guild_subscription: "Premium App"
};

export interface BadgeOption {
    id: string;
    label: string;
    icon: string | null;
}

export function badgeOption(id: string): BadgeOption {
    const asset = getBadgeAsset(id);
    const icon = KNOWN_BADGES[id] ? badgeIcon(KNOWN_BADGES[id][1]) : asset ? badgeIcon(asset.icon) : null;

    const tenure = id.match(/^premium_tenure_(\d+)_month/);
    const booster = id.match(/^guild_booster_lvl(\d+)$/);
    const label = KNOWN_BADGES[id]?.[0]
        ?? PROFILE_BADGE_NAMES[id]
        ?? (tenure && `Nitro ${TENURE_NAMES[tenure[1]] ?? `${tenure[1]} Months`}`)
        ?? (booster && `Server Booster Level ${booster[1]}`)
        ?? asset?.description.split(/ since /i)[0]
        ?? id.replace(/_/g, " ").replace(/\b\w/g, c => c.toUpperCase());

    return { id, label, icon };
}

export const STATIC_BADGE_IDS = Object.keys(KNOWN_BADGES);

export interface NitroInfo {
    sure: boolean;
    reasons: string[];
}

export interface Row {
    id: string;
    user: User;
    member: GuildMember;
    name: string;
    haystack: string;
    createdAt: number;
    joinedAt: number;
    owner: boolean;
    admin: boolean;
    modPerms: string[];
    ownerPerms: string[];
    /** Milliseconds between account creation and joining, null when the join date is unknown. */
    joinGap: number | null;
    nitro: NitroInfo | null;
    badges: string[];
    muted: string[];
    /** Messages found by the scan, -1 when the exact count is unknown, undefined when not scanned. */
    messages: number | undefined;
    join: JoinInfo | undefined;
}

interface Context {
    guild: Guild;
    roles: Record<string, Role>;
    everyone: bigint;
    all: bigint;
    channels: Channel[];
    memberOverwrites: Set<string>;
    writeByRoles: Map<string, string | null>;
    silent: Record<string, number> | undefined;
    now: number;
}

function makeContext(guild: Guild): Context {
    const roles = GuildRoleStore.getRolesSnapshot(guild.id);
    const channels = Object.values(ChannelStore.getMutableGuildChannelsForGuild(guild.id)).filter(c => WRITABLE_CHANNELS.has(c.type));
    const memberOverwrites = new Set<string>();
    for (const channel of channels)
        for (const overwrite of Object.values(channel.permissionOverwrites))
            if (overwrite.type === 1) memberOverwrites.add(overwrite.id);

    return {
        guild,
        roles,
        everyone: roles[guild.id]?.permissions ?? 0n,
        all: Object.values(PermissionsBits).reduce((a, b) => a | b, 0n),
        channels,
        memberOverwrites,
        writeByRoles: new Map(),
        silent: getSilent(guild.id),
        now: Date.now()
    };
}

function channelPermissions(ctx: Context, channel: Channel, member: GuildMember, base: bigint) {
    const overwrites = channel.permissionOverwrites;
    let perms = base;

    const everyone = overwrites[ctx.guild.id];
    if (everyone) perms = (perms & ~everyone.deny) | everyone.allow;

    let allow = 0n, deny = 0n;
    for (const id of member.roles) {
        const overwrite = overwrites[id];
        if (overwrite) {
            allow |= overwrite.allow;
            deny |= overwrite.deny;
        }
    }
    perms = (perms & ~deny) | allow;

    const own = overwrites[member.userId];
    if (own) perms = (perms & ~own.deny) | own.allow;
    return perms;
}

function writeBlock(ctx: Context, member: GuildMember, base: bigint) {
    if (!ctx.channels.length) return null;
    const canWrite = PermissionsBits.VIEW_CHANNEL | PermissionsBits.SEND_MESSAGES;
    if (ctx.channels.some(c => (channelPermissions(ctx, c, member, base) & canWrite) === canWrite)) return null;
    return base & PermissionsBits.SEND_MESSAGES
        ? "Blocked from writing in every channel"
        : "No permission to send messages";
}

function nitroInfo(user: User, member: GuildMember): NitroInfo | null {
    const profile = UserProfileStore.getUserProfile(user.id);
    const cached = getCachedProfile(user.id);
    const premium = user.premiumType || (profile ? profile.premiumType ?? 0 : cached && cached.p >= 0 ? cached.p : undefined);

    if (premium) return { sure: true, reasons: [NITRO_NAMES[premium] ?? "Nitro"] };
    if (premium === 0) return null;

    const reasons: string[] = [];
    if (user.avatar?.startsWith("a_")) reasons.push("Animated avatar");
    if (user.banner) reasons.push("Profile banner");
    if (member.avatar) reasons.push("Server avatar");
    if (user.displayNameStyles) reasons.push("Display name style");
    if (member.premiumSince) reasons.push("Boosting the server");
    return reasons.length ? { sure: false, reasons } : null;
}

function badgeIds(user: User) {
    const ids = new Set(FLAG_BADGES.filter(([flag]) => user.publicFlags & flag).map(([, id]) => id));
    const profileBadges = UserProfileStore.getUserProfile(user.id)?.badges.map(b => b.id) ?? getCachedProfile(user.id)?.b ?? [];
    for (const id of profileBadges) ids.add(id);
    return [...ids];
}

function makeRow(ctx: Context, member: GuildMember): Row | null {
    const user = UserStore.getUser(member.userId);
    if (!user) return null;

    const owner = ctx.guild.ownerId === user.id;
    let base = ctx.everyone;
    for (const id of member.roles) base |= ctx.roles[id]?.permissions ?? 0n;
    const admin = owner || (base & PermissionsBits.ADMINISTRATOR) !== 0n;
    const perms = admin ? ctx.all : base;

    const muted: string[] = [];
    const timeoutEnd = member.communicationDisabledUntil ? Date.parse(member.communicationDisabledUntil) : 0;
    if (timeoutEnd > ctx.now) muted.push(`Timed out until ${new Date(timeoutEnd).toLocaleString()}`);
    if (member.isPending) muted.push("Hasn't accepted the server rules yet");
    if (!admin) {
        let block: string | null;
        if (ctx.memberOverwrites.has(user.id)) {
            block = writeBlock(ctx, member, base);
        } else {
            const key = member.roles.join();
            block = ctx.writeByRoles.has(key) ? ctx.writeByRoles.get(key) ?? null : writeBlock(ctx, member, base);
            ctx.writeByRoles.set(key, block);
        }
        if (block) muted.push(block);
    }
    if (VoiceStateStore.getVoiceState(ctx.guild.id, user.id)?.mute) muted.push("Server muted in voice");

    const createdAt = user.createdAt.getTime();
    const joinedAt = member.joinedAt ? Date.parse(member.joinedAt) : NaN;
    const name = member.nick ?? user.globalName ?? user.username;

    return {
        id: user.id,
        user,
        member,
        name,
        haystack: `${name} ${user.username} ${user.globalName ?? ""} ${member.nick ?? ""} ${user.id}`.toLowerCase(),
        createdAt,
        joinedAt,
        owner,
        admin,
        modPerms: admin ? [] : MOD_PERMS.filter(([perm]) => perms & PermissionsBits[perm]).map(([, label]) => label),
        ownerPerms: admin ? [owner ? "Server Owner" : "Administrator"] : OWNER_PERMS.filter(([perm]) => perms & PermissionsBits[perm]).map(([, label]) => label),
        joinGap: Number.isNaN(joinedAt) ? null : joinedAt - createdAt,
        nitro: nitroInfo(user, member),
        badges: badgeIds(user),
        muted,
        messages: ctx.silent?.[user.id],
        join: joinInfo.get(`${ctx.guild.id}-${user.id}`)
    };
}

/** Rows are cached per member record, Discord replaces the record whenever the member changes. */
export function buildRows(guild: Guild, cache: WeakMap<GuildMember, Row>) {
    const ctx = makeContext(guild);
    const rows: Row[] = [];
    for (const member of GuildMemberStore.getMembers(guild.id)) {
        let row = cache.get(member);
        if (!row) {
            const fresh = makeRow(ctx, member);
            if (!fresh) continue;
            cache.set(member, row = fresh);
        }
        rows.push(row);
    }
    return rows;
}

export interface Filter {
    id: string;
    label: string;
    description: string;
    icon?: string | null;
    test(row: Row): boolean;
}

const HOUR = 3600_000;
const DAY = 24 * HOUR;

export function mainFilters(altWindowHours: number): Filter[] {
    return [
        { id: "silent", label: "Silent Users", description: "Never wrote a message in a channel you can read. Needs the message scan.", test: r => r.messages === 0 },
        { id: "alts", label: "Possible ALTs", description: `Joined within ${altWindowHours} hours of creating their Discord account.`, test: r => r.joinGap !== null && r.joinGap <= altWindowHours * HOUR },
        { id: "mod", label: "Mod Powers", description: "Can kick, ban, timeout, manage messages or nicknames, or moderate voice.", test: r => r.admin || r.modPerms.length > 0 },
        { id: "owner", label: "Owner Powers", description: "Server owner, administrators, and members who can manage the server, roles, channels or webhooks.", test: r => r.ownerPerms.length > 0 },
        { id: "nitro", label: "Nitro Users", description: "Confirmed from their profile, or likely from Nitro only perks like animated avatars and banners.", test: r => r.nitro !== null },
        { id: "muted", label: "Muted Users", description: "Timed out, server muted in voice, pending rules screening, or unable to write in any channel.", test: r => r.muted.length > 0 }
    ];
}

export function extraFilters(newAccountDays: number): Filter[] {
    const now = Date.now();
    return [
        { id: "boosters", label: "Boosters", description: "Currently boosting the server.", test: r => !!r.member.premiumSince },
        { id: "bots", label: "Bots", description: "Bot accounts.", test: r => r.user.bot },
        { id: "new", label: "New Accounts", description: `Discord account created in the last ${newAccountDays} days.`, test: r => now - r.createdAt <= newAccountDays * DAY },
        { id: "noRoles", label: "No Roles", description: "Members without any role.", test: r => !r.member.roles.length },
        { id: "defaultAvatar", label: "Default Avatar", description: "Never set an avatar.", test: r => !r.user.avatar },
        { id: "rejoined", label: "Rejoined", description: "Left the server and joined again.", test: r => (r.member.flags & GuildMemberFlags.DID_REJOIN) !== 0 },
        { id: "pending", label: "Pending Screening", description: "Haven't accepted the server rules yet.", test: r => !!r.member.isPending },
        { id: "spammers", label: "Flagged Spammers", description: "Accounts Discord flagged as likely spammers.", test: r => (r.user.publicFlags & UserFlags.SPAMMER) !== 0 },
        { id: "quarantined", label: "Quarantined", description: "AutoMod quarantined their name, bio or server tag.", test: r => (r.member.flags & QUARANTINE_FLAGS) !== 0 },
        { id: "unusualDms", label: "Unusual DM Activity", description: "Discord flagged unusual DM activity. Only moderators can see this.", test: r => !!r.member.unusualDMActivityUntil && Date.parse(r.member.unusualDMActivityUntil) > now }
    ];
}

export function badgeFilters(ids: string[]): Filter[] {
    return ids.map(id => {
        const { label, icon } = badgeOption(id);
        return { id: `badge:${id}`, label: `${label} Badge`, description: `Has the ${label} badge.`, icon, test: r => r.badges.includes(id) };
    });
}

export const SORTS = {
    joinedDesc: { label: "Joined: newest first", compare: (a: Row, b: Row) => (b.joinedAt || 0) - (a.joinedAt || 0) },
    joinedAsc: { label: "Joined: oldest first", compare: (a: Row, b: Row) => (a.joinedAt || Infinity) - (b.joinedAt || Infinity) },
    createdDesc: { label: "Account: newest first", compare: (a: Row, b: Row) => b.createdAt - a.createdAt },
    createdAsc: { label: "Account: oldest first", compare: (a: Row, b: Row) => a.createdAt - b.createdAt },
    name: { label: "Name: A to Z", compare: (a: Row, b: Row) => a.name.localeCompare(b.name) },
    messages: { label: "Messages: most first", compare: (a: Row, b: Row) => messageRank(b) - messageRank(a) }
} as const;

function messageRank({ messages }: Row) {
    return messages === -1 ? 0.5 : messages ?? -1;
}

export type SortId = keyof typeof SORTS;

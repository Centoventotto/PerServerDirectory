/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { Button } from "@components/Button";
import ErrorBoundary from "@components/ErrorBoundary";
import { Notice } from "@components/Notice";
import { classNameFactory } from "@utils/css";
import { copyWithToast, openPrivateChannel } from "@utils/discord";
import { saveFile } from "@utils/web";
import type { Guild, GuildMember, RenderModalProps } from "@vencord/discord-types";
import { Avatar, Clickable, ContextMenuApi, GuildMemberCountStore, GuildMemberStore, GuildRoleStore, GuildStore, lodash, Menu, Modal, moment, openModal, openUserProfileModal, ScrollerThin, SearchableSelect, Select, showToast, TextInput, Tooltip, useEffect, useMemo, useRef, UserStore, useState, useStateFromStores } from "@webpack/common";
import type { MouseEvent, ReactNode } from "react";

import { badgeFilters, badgeOption, buildRows, extraFilters, Filter, mainFilters, Row, SortId, SORTS, STATIC_BADGE_IDS } from "./data";
import { canLoadAllMembers, Control, getKnownBadgeIds, loadAllMembers, logger, Progress, resetSilent, scanProfiles, scanSilent } from "./net";
import { settings } from "./settings";

export const cl = classNameFactory("vc-serverdir-");

const PAGE_SIZE = 100;
const SETTING_KEYS = ["altWindowHours", "newAccountDays", "autoLoadMembers"] satisfies (keyof typeof settings.store)[];

const TASKS = {
    load: { label: "Loading members", done: "Every member is loaded." },
    silent: { label: "Scanning messages", done: "Message scan finished." },
    profiles: { label: "Scanning profiles", done: "Profile scan finished." }
} as const;

type TaskKind = keyof typeof TASKS;

interface Task {
    kind: TaskKind;
    done: number;
    total: number;
}

const JOIN_SOURCES: Record<number, string> = {
    1: "a bot invite", 2: "an integration", 3: "Server Discovery", 4: "a Student Hub", 5: "an invite", 6: "the vanity URL", 7: "manual approval"
};

const SORT_OPTIONS = Object.entries(SORTS).map(([value, { label }]) => ({ value, label }));

export function openDirectory(guildId: string) {
    openModal(props => (
        <ErrorBoundary>
            <DirectoryModal modalProps={props} guildId={guildId} />
        </ErrorBoundary>
    ));
}

const fmtDate = (ts: number) => Number.isNaN(ts) ? "unknown" : new Date(ts).toLocaleDateString();

function openProfile(userId: string, guildId: string) {
    openUserProfileModal({ userId, guildId, sourceAnalyticsLocations: ["username"] })
        .catch(e => logger.error("Failed to open profile", e));
}

function openMemberMenu(event: MouseEvent, row: Row, guildId: string, closeModal: () => void) {
    ContextMenuApi.openContextMenu(event, () => (
        <Menu.Menu navId="vc-server-directory-member" onClose={ContextMenuApi.closeContextMenu} aria-label="Member actions">
            <Menu.MenuItem id="vc-serverdir-profile" label="Open Profile" action={() => openProfile(row.id, guildId)} />
            <Menu.MenuItem id="vc-serverdir-message" label="Message" action={() => { closeModal(); openPrivateChannel(row.id); }} />
            <Menu.MenuItem id="vc-serverdir-copy-id" label="Copy User ID" action={() => copyWithToast(row.id, "User ID copied.")} />
            <Menu.MenuItem id="vc-serverdir-copy-name" label="Copy Username" action={() => copyWithToast(row.user.username, "Username copied.")} />
        </Menu.Menu>
    ));
}

function exportCsv(rows: Row[], guild: Guild) {
    const cell = (value: string | number) => `"${String(value).replace(/"/g, '""')}"`;
    const iso = (ts: number) => Number.isNaN(ts) ? "" : new Date(ts).toISOString();
    const header = ["User ID", "Username", "Display Name", "Joined", "Account Created", "Roles", "Owner Powers", "Mod Powers", "Nitro", "Muted", "Messages", "Badges"];
    const lines = rows.map(r => [
        r.id, r.user.username, r.name, iso(r.joinedAt), iso(r.createdAt),
        r.member.roles.map(id => GuildRoleStore.getRole(guild.id, id)?.name ?? id).join("; "),
        r.ownerPerms.join("; "), r.modPerms.join("; "),
        r.nitro ? r.nitro.sure ? "Yes" : "Likely" : "",
        r.muted.join("; "),
        r.messages === undefined ? "" : r.messages === -1 ? "1+" : r.messages,
        r.badges.map(id => badgeOption(id).label).join("; ")
    ].map(cell).join(","));

    saveFile(new File(["﻿" + [header.map(cell).join(","), ...lines].join("\r\n")], `${guild.name} members.csv`, { type: "text/csv" }));
}

function applyFilters(rows: Row[], chosen: Filter[], matchAll: boolean) {
    if (!chosen.length) return rows.slice();
    return rows.filter(r => matchAll ? chosen.every(f => f.test(r)) : chosen.some(f => f.test(r)));
}

function Tag({ tone, tip, children }: { tone: string; tip?: string; children: ReactNode; }) {
    if (!tip) return <span className={cl("tag", `tag-${tone}`)}>{children}</span>;
    return (
        <Tooltip text={tip}>
            {props => <span {...props} className={cl("tag", `tag-${tone}`)}>{children}</span>}
        </Tooltip>
    );
}

function BadgeIcon({ id }: { id: string; }) {
    const { label, icon } = badgeOption(id);
    if (!icon) return null;
    return (
        <Tooltip text={label}>
            {props => <img {...props} className={cl("badge")} src={icon} alt={label} />}
        </Tooltip>
    );
}

function MemberTags({ row, altWindowHours }: { row: Row; altWindowHours: number; }) {
    const { user, member, nitro, messages, join } = row;
    const inviter = join?.inviterId ? UserStore.getUser(join.inviterId) : null;

    return (
        <>
            {user.bot && <Tag tone="bot">Bot</Tag>}
            {row.owner
                ? <Tag tone="owner">👑 Owner</Tag>
                : row.admin
                    ? <Tag tone="owner" tip="Has every permission.">🛡️ Administrator</Tag>
                    : row.ownerPerms.length > 0 && <Tag tone="owner" tip={row.ownerPerms.join(", ")}>Owner Powers</Tag>}
            {row.modPerms.length > 0 && <Tag tone="mod" tip={row.modPerms.join(", ")}>Mod Powers</Tag>}
            {row.joinGap !== null && row.joinGap <= altWindowHours * 3600_000 && (
                <Tag tone="alt" tip={`Joined ${moment.duration(row.joinGap).humanize()} after creating the account.`}>Possible ALT</Tag>
            )}
            {nitro && (
                <Tag tone="nitro" tip={nitro.sure ? nitro.reasons.join(", ") : `Likely, because of: ${nitro.reasons.join(", ")}.`}>
                    {nitro.sure ? "Nitro" : "Nitro?"}
                </Tag>
            )}
            {row.muted.length > 0 && <Tag tone="muted" tip={row.muted.join(". ")}>Muted</Tag>}
            {messages === 0 && <Tag tone="silent" tip="No messages found in channels you can read.">Silent</Tag>}
            {messages !== undefined && messages !== 0 && (
                <Tag tone="neutral">{messages === -1 ? "Has written" : `${messages.toLocaleString()} message${messages === 1 ? "" : "s"}`}</Tag>
            )}
            {member.premiumSince && <Tag tone="booster" tip={`Boosting since ${fmtDate(Date.parse(member.premiumSince))}.`}>Booster</Tag>}
            {inviter
                ? <Tag tone="neutral" tip={join?.code ? `Invite code ${join.code}` : undefined}>Invited by @{inviter.username}</Tag>
                : join?.source !== undefined && JOIN_SOURCES[join.source] && <Tag tone="neutral">Joined via {JOIN_SOURCES[join.source]}</Tag>}
        </>
    );
}

function MemberRow({ row, guildId, altWindowHours, closeModal }: { row: Row; guildId: string; altWindowHours: number; closeModal(): void; }) {
    return (
        <Clickable
            className={cl("row")}
            onClick={() => openProfile(row.id, guildId)}
            onContextMenu={e => openMemberMenu(e, row, guildId, closeModal)}
        >
            <Avatar src={row.user.getAvatarURL(guildId, 80)} size="SIZE_40" />
            <div className={cl("row-main")}>
                <div className={cl("row-title")}>
                    <span className={cl("name")}>{row.name}</span>
                    <span className={cl("username")}>{row.user.username}</span>
                    {row.badges.map(id => <BadgeIcon key={id} id={id} />)}
                </div>
                <div className={cl("tags")}>
                    <MemberTags row={row} altWindowHours={altWindowHours} />
                </div>
            </div>
            <div className={cl("dates")}>
                <span>Joined {fmtDate(row.joinedAt)}</span>
                <span>Created {fmtDate(row.createdAt)}</span>
            </div>
        </Clickable>
    );
}

function DirectoryModal({ modalProps, guildId }: { modalProps: RenderModalProps; guildId: string; }) {
    const guild = useStateFromStores([GuildStore], () => GuildStore.getGuild(guildId));
    const roles = useStateFromStores([GuildRoleStore], () => GuildRoleStore.getRolesSnapshot(guildId));
    const total = useStateFromStores([GuildMemberCountStore], () => GuildMemberCountStore.getMemberCount(guildId));
    const { altWindowHours, newAccountDays, autoLoadMembers } = settings.use(SETTING_KEYS);

    const [query, setQuery] = useState("");
    const [active, setActive] = useState<string[]>([]);
    const [matchAll, setMatchAll] = useState(true);
    const [sort, setSort] = useState<SortId>("joinedDesc");
    const [roleId, setRoleId] = useState("");
    const [limit, setLimit] = useState(PAGE_SIZE);
    const [scanVersion, setScanVersion] = useState(0);
    const [task, setTask] = useState<Task | null>(null);
    const control = useRef<Control | null>(null);
    const [memberTick, setMemberTick] = useState(0);

    useEffect(() => {
        const bump = lodash.throttle(() => setMemberTick(t => t + 1), 1000);
        GuildMemberStore.addChangeListener(bump);
        return () => {
            GuildMemberStore.removeChangeListener(bump);
            bump.cancel();
        };
    }, []);

    const cache = useMemo(() => new WeakMap<GuildMember, Row>(), [roles, scanVersion]);
    const rows = useMemo(() => guild ? buildRows(guild, cache) : [], [guild, memberTick, cache]);
    const canLoad = !!guild && canLoadAllMembers(guild);

    const badgeIds = useMemo(() => [...new Set([...STATIC_BADGE_IDS, ...getKnownBadgeIds(), ...rows.flatMap(r => r.badges)])], [rows]);
    const groups = useMemo(() => [
        { title: "Filters", filters: mainFilters(altWindowHours) },
        { title: "More", filters: extraFilters(newAccountDays) },
        { title: "Badges", filters: badgeFilters(badgeIds) }
    ], [altWindowHours, newAccountDays, badgeIds]);
    const allFilters = useMemo(() => groups.flatMap(g => g.filters), [groups]);

    const searched = useMemo(() => {
        const q = query.trim().toLowerCase();
        return rows.filter(r => (!q || r.haystack.includes(q)) && (!roleId || r.member.roles.includes(roleId)));
    }, [rows, query, roleId]);

    const counts = useMemo(() => new Map(allFilters.map(f => [f.id, searched.reduce((n, r) => f.test(r) ? n + 1 : n, 0)])), [searched, allFilters]);
    const chosen = allFilters.filter(f => active.includes(f.id));
    const visible = useMemo(() => applyFilters(searched, chosen, matchAll).sort(SORTS[sort].compare), [searched, active, matchAll, sort, allFilters]);

    const silentTargets = useMemo(() => applyFilters(searched, chosen.filter(f => f.id !== "silent"), matchAll)
        .filter(r => !r.user.bot && r.messages === undefined).map(r => r.id), [searched, active, matchAll, allFilters]);
    const profileTargets = useMemo(() => applyFilters(searched, chosen.filter(f => f.id !== "nitro" && !f.id.startsWith("badge:")), matchAll)
        .filter(r => !r.user.bot).map(r => r.id), [searched, active, matchAll, allFilters]);

    const roleOptions = useMemo(() => [
        { value: "", label: "Any role" },
        ...GuildRoleStore.getSortedRoles(guildId).filter(r => r.id !== guildId).map(r => ({ value: r.id, label: r.name }))
    ], [roles]);

    async function run(kind: TaskKind, job: (ctl: Control, progress: Progress) => Promise<void>) {
        if (control.current) return;
        const ctl: Control = { cancelled: false };
        control.current = ctl;
        setTask({ kind, done: 0, total: 0 });
        let ticks = 0;
        try {
            await job(ctl, (done, total) => {
                setTask({ kind, done, total });
                if (++ticks % 20 === 0) setScanVersion(v => v + 1);
            });
            if (!ctl.cancelled) showToast({ text: TASKS[kind].done, variant: "success" });
        } catch (e) {
            logger.error(`${TASKS[kind].label} failed`, e);
            showToast({ text: `${TASKS[kind].label} failed, the console has the details.`, variant: "critical" });
        } finally {
            control.current = null;
            setTask(null);
            setScanVersion(v => v + 1);
        }
    }

    useEffect(() => {
        if (autoLoadMembers && canLoad && rows.length < total) run("load", (ctl, progress) => loadAllMembers(guildId, ctl, progress));
        return () => {
            if (control.current) control.current.cancelled = true;
        };
    }, []);

    if (!guild) return null;

    const toggle = (id: string) => {
        setActive(a => a.includes(id) ? a.filter(x => x !== id) : [...a, id]);
        setLimit(PAGE_SIZE);
    };

    return (
        <Modal
            {...modalProps}
            size="xl"
            title="Server Directory"
            subtitle={`${guild.name} · ${rows.length.toLocaleString()} of ${total.toLocaleString()} members loaded · ${visible.length.toLocaleString()} shown`}
            actions={[
                { text: "Export CSV", variant: "secondary", onClick: () => exportCsv(visible, guild) },
                { text: "Close", variant: "primary", onClick: modalProps.onClose }
            ]}
        >
            <div className={cl("root")}>
                {!canLoad && rows.length < total && (
                    <Notice variant="info">
                        Discord only gives the full member list to moderators. You're seeing the members your client already knows, more appear as you scroll the member list, read chats or join voice channels.
                    </Notice>
                )}

                <div className={cl("toolbar")}>
                    <div className={cl("search")}>
                        <TextInput placeholder="Search by name, username or ID" value={query} onChange={v => { setQuery(v); setLimit(PAGE_SIZE); }} />
                    </div>
                    <div className={cl("select")}>
                        <SearchableSelect
                            options={roleOptions}
                            value={roleOptions.find(o => o.value === roleId)?.value}
                            placeholder="Any role"
                            maxVisibleItems={8}
                            closeOnSelect
                            onChange={(v: string) => { setRoleId(v); setLimit(PAGE_SIZE); }}
                        />
                    </div>
                    <div className={cl("select")}>
                        <Select
                            options={SORT_OPTIONS}
                            isSelected={(v: string) => v === sort}
                            select={(v: SortId) => setSort(v)}
                            serialize={String}
                        />
                    </div>
                </div>

                {groups.map(group => (
                    <div key={group.title} className={cl("group")}>
                        <span className={cl("group-title")}>{group.title}</span>
                        <div className={cl("chips")}>
                            {group.filters.map(f => {
                                const on = active.includes(f.id);
                                const count = counts.get(f.id) ?? 0;
                                return (
                                    <Tooltip key={f.id} text={f.description}>
                                        {props => (
                                            <Button
                                                {...props}
                                                size="small"
                                                variant={on ? "primary" : "secondary"}
                                                className={cl("chip", { "chip-empty": !count && !on })}
                                                onClick={() => toggle(f.id)}
                                            >
                                                {f.icon && <img src={f.icon} className={cl("chip-icon")} alt="" />}
                                                {f.label}
                                                <span className={cl("chip-count")}>{count.toLocaleString()}</span>
                                            </Button>
                                        )}
                                    </Tooltip>
                                );
                            })}
                        </div>
                    </div>
                ))}

                <div className={cl("actions")}>
                    {chosen.length > 1 && (
                        <>
                            <span className={cl("group-title")}>Match</span>
                            <Button size="small" variant={matchAll ? "primary" : "secondary"} onClick={() => setMatchAll(true)}>All filters</Button>
                            <Button size="small" variant={matchAll ? "secondary" : "primary"} onClick={() => setMatchAll(false)}>Any filter</Button>
                            <span className={cl("spacer")} />
                        </>
                    )}
                    {task ? (
                        <>
                            <span className={cl("progress")}>
                                {TASKS[task.kind].label}{task.total > 0 && `: ${task.done.toLocaleString()} of ${task.total.toLocaleString()}`}
                            </span>
                            <Button size="small" variant="dangerSecondary" onClick={() => { if (control.current) control.current.cancelled = true; }}>Stop</Button>
                        </>
                    ) : (
                        <>
                            {canLoad && rows.length < total && (
                                <Button size="small" variant="secondary" onClick={() => run("load", (ctl, progress) => loadAllMembers(guildId, ctl, progress))}>
                                    Load all members
                                </Button>
                            )}
                            <Tooltip text="Uses Discord's message search to find who never wrote. Runs slowly to respect rate limits.">
                                {props => (
                                    <Button {...props} size="small" variant="secondary" disabled={!silentTargets.length} onClick={() => run("silent", (ctl, progress) => scanSilent(guildId, silentTargets, ctl, progress))}>
                                        Scan messages ({silentTargets.length.toLocaleString()})
                                    </Button>
                                )}
                            </Tooltip>
                            <Tooltip text="Fetches profiles to confirm Nitro and read every badge. Runs slowly to respect rate limits.">
                                {props => (
                                    <Button {...props} size="small" variant="secondary" disabled={!profileTargets.length} onClick={() => run("profiles", (ctl, progress) => scanProfiles(profileTargets, ctl, progress))}>
                                        Scan profiles ({profileTargets.length.toLocaleString()})
                                    </Button>
                                )}
                            </Tooltip>
                            <Button size="small" variant="secondary" onClick={() => { resetSilent(guildId); setScanVersion(v => v + 1); }}>
                                Forget message scan
                            </Button>
                        </>
                    )}
                </div>

                <ScrollerThin className={cl("list")} fade>
                    {visible.slice(0, limit).map(row => (
                        <MemberRow key={row.id} row={row} guildId={guildId} altWindowHours={altWindowHours} closeModal={modalProps.onClose} />
                    ))}
                    {!visible.length && <div className={cl("empty")}>No members match these filters.</div>}
                    {visible.length > limit && (
                        <div className={cl("more")}>
                            <Button size="small" variant="secondary" onClick={() => setLimit(l => l + PAGE_SIZE)}>
                                Show more ({(visible.length - limit).toLocaleString()} left)
                            </Button>
                        </div>
                    )}
                </ScrollerThin>
            </div>
        </Modal>
    );
}

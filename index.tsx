/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import "./styles.css";

import { NavContextMenuPatchCallback } from "@api/ContextMenu";
import { ChannelToolbarButton } from "@api/HeaderBar";
import ErrorBoundary from "@components/ErrorBoundary";
import definePlugin from "@utils/types";
import type { Guild } from "@vencord/discord-types";
import { Menu, SelectedGuildStore, useStateFromStores } from "@webpack/common";
import type { SVGProps } from "react";

import { openDirectory } from "./DirectoryModal";
import { flushSave, loadCaches, logger, markActive } from "./net";
import { settings } from "./settings";

const TOOLBAR_KEYS = ["toolbarButton"] satisfies (keyof typeof settings.store)[];

function DirectoryIcon(props: SVGProps<SVGSVGElement>) {
    return (
        <svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true" {...props}>
            <path d="M9 4a4 4 0 1 1 0 8 4 4 0 0 1 0-8Zm0 10c3.3 0 6 1.6 6 3.6V20H3v-2.4C3 15.6 5.7 14 9 14Zm8.5-6a3 3 0 0 1 2.47 4.7l2.27 2.26-1.42 1.42-2.26-2.27A3 3 0 1 1 17.5 8Zm0 2a1 1 0 1 0 0 2 1 1 0 0 0 0-2Z" />
        </svg>
    );
}

const ToolbarButton = ErrorBoundary.wrap(() => {
    const { toolbarButton } = settings.use(TOOLBAR_KEYS);
    const guildId = useStateFromStores([SelectedGuildStore], () => SelectedGuildStore.getGuildId());
    if (!toolbarButton || !guildId) return null;

    return (
        <ChannelToolbarButton
            icon={DirectoryIcon}
            tooltip="Server Directory"
            aria-label="Server Directory"
            onClick={() => openDirectory(guildId)}
        />
    );
}, { noop: true });

const GuildMenuPatch: NavContextMenuPatchCallback = (children, { guild }: { guild?: Guild; }) => {
    if (!guild) return;
    children.push(
        <Menu.MenuGroup>
            <Menu.MenuItem
                id="vc-server-directory"
                label="Server Directory"
                icon={DirectoryIcon}
                action={() => openDirectory(guild.id)}
            />
        </Menu.MenuGroup>
    );
};

export default definePlugin({
    name: "ServerDirectory",
    description: "Adds a Server Directory to every server to browse its members, open their profiles and filter silent users, possible alts, moderators, managers, Nitro users, badges and muted members.",
    authors: [{ name: "centoventotto", id: 838808975558311948n }],
    tags: ["Servers", "Utility"],
    searchTerms: ["members", "member list", "alts", "silent", "lurkers", "badges", "nitro", "moderators", "muted", "timeout"],
    dependencies: ["HeaderBarAPI", "ContextMenuAPI"],
    settings,

    headerBarButton: {
        icon: DirectoryIcon,
        location: "channeltoolbar",
        render: () => <ToolbarButton />
    },

    contextMenus: {
        "guild-context": GuildMenuPatch,
        "guild-header-popout": GuildMenuPatch
    },

    flux: {
        MESSAGE_CREATE({ guildId, message, optimistic }: { guildId?: string; message: { author: { id: string; }; }; optimistic?: boolean; }) {
            if (guildId && !optimistic) markActive(guildId, message.author.id);
        }
    },

    start() {
        loadCaches().catch(e => logger.error("Failed to load saved scans", e));
    },

    stop() {
        flushSave();
    }
});

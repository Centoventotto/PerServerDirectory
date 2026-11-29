/*
 * Vencord, a Discord client mod
 * Copyright (c) 2026 Vendicated and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { definePluginSettings } from "@api/Settings";
import { OptionType } from "@utils/types";

export const settings = definePluginSettings({
    toolbarButton: {
        type: OptionType.BOOLEAN,
        description: "Show the Server Directory button in the channel toolbar of every server.",
        default: true
    },
    autoLoadMembers: {
        type: OptionType.BOOLEAN,
        description: "Load the full member list as soon as you open the directory on servers where you have moderation permissions.",
        default: true
    },
    altWindowHours: {
        type: OptionType.SLIDER,
        description: "Possible ALTs: how many hours can pass between account creation and joining the server.",
        markers: [1, 6, 12, 24, 48, 72, 168],
        default: 24,
        stickToMarkers: true
    },
    newAccountDays: {
        type: OptionType.SLIDER,
        description: "New Accounts: how young an account must be, in days.",
        markers: [1, 3, 7, 14, 30, 60, 90],
        default: 7,
        stickToMarkers: true
    },
    searchDelay: {
        type: OptionType.SLIDER,
        description: "Silent Users scan: pause between message searches, in milliseconds. Lower is faster but hits rate limits sooner.",
        markers: [500, 1000, 1500, 2000, 3000, 5000],
        default: 1500,
        stickToMarkers: true
    },
    profileDelay: {
        type: OptionType.SLIDER,
        description: "Profile scan: pause between profile fetches, in milliseconds. Lower is faster but hits rate limits sooner.",
        markers: [1000, 1500, 2000, 3000, 5000, 8000],
        default: 2000,
        stickToMarkers: true
    }
});

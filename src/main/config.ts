/**
 * Client ID of the launcher's Azure app registration, approved by Mojang for the
 * Minecraft API. Once set, every copy of the launcher can sign players in with
 * Microsoft and they never see any setup. Leave empty until the app is approved:
 * Microsoft sign-in then shows as "not available yet" and players use offline mode.
 *
 * A client ID is public information (it's visible in every sign-in URL), so it is
 * fine to keep it in the source code.
 */
export const MS_CLIENT_ID = "";

/**
 * Application ID of the launcher's Discord app (discord.com/developers/applications).
 * Free, no approval needed. Public information. Leave empty to turn Discord status off.
 */
export const DISCORD_CLIENT_ID = "";

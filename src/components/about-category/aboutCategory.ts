import TemplateCache from '../../utils/templateCache';
import { VALID_EXTERNAL_PLAYERS, type ExternalPlayer } from '../../interfaces/ExternalPlayerTypes';

export function getAboutCategoryTemplate(
    version: string,
    discordRichPresence: boolean,
    enableTransparentThemes: boolean,
    autokillService: boolean = true,
    hardwareAcceleration: boolean = true,
    currentExternalPlayer: ExternalPlayer = 'disabled',
    vlcCustomPath: string = '',
    mpvCustomPath: string = '',
    potplayerCustomPath: string = '',
    closeToTray: boolean = false
): string {
    let template = TemplateCache.load(__dirname, 'about-category');

    template = template
        .replace("{{ version }}", version)
        .replace("{{ discordrichpresence }}", discordRichPresence ? "checked" : "")
        .replace("{{ discordrichpresence_aria }}", String(discordRichPresence))
        .replace("{{ closeToTray }}", closeToTray ? "checked" : "")
        .replace("{{ closeToTray_aria }}", String(closeToTray))
        .replace("{{ enableTransparentThemes }}", enableTransparentThemes ? "checked" : "")
        .replace("{{ enableTransparentThemes_aria }}", String(enableTransparentThemes))
        .replace("{{ autokillService }}", autokillService ? "checked" : "")
        .replace("{{ autokillService_aria }}", String(autokillService))
        .replace("{{ hardwareAcceleration }}", hardwareAcceleration ? "checked" : "")
        .replace("{{ hardwareAcceleration_aria }}", String(hardwareAcceleration));

    VALID_EXTERNAL_PLAYERS.forEach(player => {
        const placeholder = `{{ selected_${player} }}`;
        const replacement = (currentExternalPlayer === player) ? "selected" : "";
        template = template.replace(placeholder, replacement);
    });

    template = template
        .replace('{{ vlc_path_display }}', currentExternalPlayer === 'vlc' ? '' : 'none')
        .replace('{{ mpv_path_display }}', currentExternalPlayer === 'mpv' ? '' : 'none')
        .replace('{{ potplayer_path_display }}', currentExternalPlayer === 'potplayer' ? '' : 'none')
        .replace('{{ vlc_custom_path }}', vlcCustomPath)
        .replace('{{ mpv_custom_path }}', mpvCustomPath)
        .replace('{{ potplayer_custom_path }}', potplayerCustomPath);

    return template;
}
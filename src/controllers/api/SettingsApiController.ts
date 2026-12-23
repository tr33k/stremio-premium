import { ipcMain } from 'electron';
import PluginOption from '../../interfaces/PluginSettingSchema';
import { ENHANCED_API, FILE_EXTENSIONS } from '../../constants';
import Properties from '../../core/Properties';
import logger from '../../utils/logger';
import { existsSync, readdirSync, readFileSync, writeFileSync } from 'fs';
import { join, resolve, sep } from 'path';

// Plugins identify themselves by file name over IPC. Only accept names of plugins
// that are actually installed (no paths, no "..") so a plugin can only touch its
// own config.
function installedPlugin(pluginFileName: unknown): string | null {
    if (typeof pluginFileName !== 'string') return null;
    const fileName = pluginFileName + FILE_EXTENSIONS.PLUGIN;
    const match = readdirSync(Properties.pluginsPath).find(f => f === fileName);
    return match ? match.slice(0, -FILE_EXTENSIONS.PLUGIN.length) : null;
}

function configPath(plugin: string): string {
    const root = resolve(Properties.pluginsPath);
    const path = resolve(join(root, plugin + FILE_EXTENSIONS.PLUGIN_CONFIG));
    if (!path.startsWith(root + sep)) throw new Error('Plugin config path escapes the plugins folder');
    return path;
}

function readConfig(plugin: string): Record<string, unknown> {
    const path = configPath(plugin);
    if (!existsSync(path)) return {};
    return JSON.parse(readFileSync(path, 'utf-8')) ?? {};
}

const registeredPluginSchemas: Record<string, PluginOption[]> = {};

export function setupPluginSettingsAPI() {
    ipcMain.handle(ENHANCED_API.GET_SETTING, (_, pluginFileName, key) => {
        const plugin = installedPlugin(pluginFileName);
        if (!plugin || typeof key !== 'string') return Promise.reject(new Error('Unknown plugin or invalid key.'));
        if (!existsSync(configPath(plugin))) {
            logger.warn(`No config found for plugin ${plugin}`);
            writeFileSync(configPath(plugin), JSON.stringify({}));
            return Promise.reject(new Error(`No config found (${plugin}${FILE_EXTENSIONS.PLUGIN_CONFIG})!`));
        }
        return readConfig(plugin)[key] ?? null;
    });

    ipcMain.handle(ENHANCED_API.GET_SETTINGS, (_, pluginFileName) => {
        const plugin = installedPlugin(pluginFileName);
        if (!plugin) return Promise.reject(new Error('Unknown plugin.'));
        if (!existsSync(configPath(plugin))) {
            logger.warn(`No config found for plugin ${plugin}`);
            writeFileSync(configPath(plugin), JSON.stringify({}));
            return Promise.reject(new Error(`No config found (${plugin}${FILE_EXTENSIONS.PLUGIN_CONFIG})!`));
        }
        return readConfig(plugin);
    });

    ipcMain.handle(ENHANCED_API.SAVE_SETTING, (event, pluginFileName, key, value) => {
        const plugin = installedPlugin(pluginFileName);
        if (!plugin || typeof key !== 'string') return false;

        const config = readConfig(plugin);
        if (!existsSync(configPath(plugin))) logger.info(`No config found for plugin ${plugin}. Creating new config file with setting ${key}.`);
        config[key] = value;
        writeFileSync(configPath(plugin), JSON.stringify(config, null, 2));

        event.sender.send(`${ENHANCED_API.ON_SETTINGS_SAVED}:${plugin}`, config);
        return true;
    });

    ipcMain.handle(ENHANCED_API.REGISTER_SETTINGS, (_, pluginFileName, pluginSchema) => {
        const plugin = installedPlugin(pluginFileName);
        if (!Array.isArray(pluginSchema)) {
            logger.error("Invalid plugin options schema received. Expected an array of options.");
            return Promise.reject(new Error("Invalid plugin options schema. Ensure it follows the correct structure."));
        }
        if (!plugin) {
            logger.error(`Plugin file not found for registering options: ${String(pluginFileName)}${FILE_EXTENSIONS.PLUGIN}`);
            return Promise.reject(new Error("Plugin file not found."));
        }

        if (!existsSync(configPath(plugin))) {
            logger.info(`No config found for plugin ${plugin}. Creating new config file.`);
            writeFileSync(configPath(plugin), JSON.stringify({}));
        }

        if (registeredPluginSchemas[plugin]) {
            return Promise.reject(new Error(`Plugin ${plugin} already has a settings schema registered!`));
        }

        registeredPluginSchemas[plugin] = pluginSchema;
        logger.info(`Registered options for plugin ${plugin}: ${JSON.stringify(pluginSchema)}`);
        return true;
    });

    ipcMain.handle(ENHANCED_API.CLEAR_REGISTERED_SETTINGS, (_, pluginFileName) => {
        if(registeredPluginSchemas[pluginFileName]) {
            delete registeredPluginSchemas[pluginFileName];
            return true;
        }

        return false;
    });

    ipcMain.handle(ENHANCED_API.GET_REGISTERED_SETTINGS, (_, pluginFileName) => {
        if (typeof pluginFileName !== 'string') {
            logger.error("Invalid plugin file name received for getting options.");
            return Promise.reject(new Error("Invalid plugin file name."));
        }
        
        return registeredPluginSchemas[pluginFileName] || null;
    });
}
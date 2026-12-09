/// <reference lib="dom" preserve="true" />

export type {
    PluginAction,
    PluginActionContext,
    PluginActionField,
    PluginActionRequest,
    PluginActionResult,
} from "./actions.js";
export type {
    PluginBlock,
    PluginBlockContent,
    PluginCell,
    PluginEdit,
    PluginIcon,
    PluginInline,
    PluginTone,
} from "./blocks.js";
export { PluginError, parseOAuthToken } from "./oauth.js";
export type { PluginRequest, PluginResponse, PluginTransport } from "./transport.js";
export type {
    DataPlugin,
    OAuthToken,
    PluginContent,
    PluginContext,
    PluginOAuth,
    PluginUser,
    PluginView,
} from "./types.js";

/** A trusted browser viewer receives its File before connecting to the reader. */
export interface FileViewerElement extends HTMLElement {
    file: File;
}
export type FileViewerConstructor = new () => FileViewerElement;
export interface FileViewerModule {
    default: FileViewerConstructor;
}
export interface FileViewerManifest {
    name: string;
    version: string;
    type: "module";
    main: string;
    dooc: { fileViewer: true };
}
export interface FileViewerRelease {
    name: string;
    version: string;
    url: string;
    sha256: string;
}

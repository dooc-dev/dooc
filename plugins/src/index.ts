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

/** A trusted browser viewer receives its File, or the URL of a claimed domain, before connecting. */
export interface FileViewerElement extends HTMLElement {
    file: File;
    /** Set instead of `file` when the viewer displays a URL on one of its domains. */
    url?: URL;
}
export interface FileViewerConstructor {
    new (): FileViewerElement;
    /** Decide whether an inline view accepts this content; without it, every file is accepted. */
    matches?: (file: File) => boolean | Promise<boolean>;
}
export interface FileViewerModule {
    default: FileViewerConstructor;
}
/** Offers the viewer as an alternate view inside a format, when its `matches` accepts the file. */
export interface FileViewerInline {
    label: string;
    /** Lowercase extensions or fence languages, without a dot. */
    formats: string[];
    /** Path of a monochrome SVG in the package. */
    icon?: string;
}
export interface FileViewerManifest {
    name: string;
    version: string;
    type: "module";
    main: string;
    dooc: {
        fileViewer: true;
        inline?: FileViewerInline;
        /** Exact domains whose URLs this viewer displays. */
        domains?: string[];
    };
}
export interface FileViewerRelease {
    name: string;
    version: string;
    url: string;
    sha256: string;
}

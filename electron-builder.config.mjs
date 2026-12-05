import appConfig from "./app.config.mjs";

/** @type {import('electron-builder').Configuration} */
export default {
  appId: appConfig.appId,
  productName: appConfig.productName,
  executableName: appConfig.executableName,
  publish: [
    {
      provider: "github",
      owner: "Tomatio13",
      repo: "vintage2",
    },
  ],
  electronUpdaterCompatibility: ">= 2.16",
  directories: {
    output: "release",
    buildResources: "build",
  },
  files: ["dist/**/*", "build/icon.png", "package.json"],
  asar: true,
  npmRebuild: true,
  asarUnpack: [
    "node_modules/node-pty/**",
    "node_modules/@agentclientprotocol/**",
    "node_modules/@openai/**",
    "node_modules/@anthropic-ai/**",
    "node_modules/diff/**",
    "node_modules/zod/**",
    "node_modules/cross-spawn/**",
    "node_modules/open/**",
    "node_modules/vscode-jsonrpc/**",
  ],
  electronFuses: {
    runAsNode: false,
    enableCookieEncryption: true,
    enableNodeOptionsEnvironmentVariable: false,
    enableNodeCliInspectArguments: false,
    enableEmbeddedAsarIntegrityValidation: true,
    onlyLoadAppFromAsar: true,
  },
  mac: {
    target: ["dmg", "zip"],
    category: "public.app-category.developer-tools",
    icon: "build/icon.png",
    artifactName: "${productName}-${version}-${arch}.${ext}",
  },
  win: {
    extraResources: [{ from: "build/monitor", to: "monitor" }],
    target: ["nsis"],
    icon: "build/icon.png",
    artifactName: "${productName}-${version}-${arch}.${ext}",
  },
  linux: {
    target: ["AppImage", "deb"],
    category: "Development",
    icon: "build/linux-icons",
    maintainer: "Tomatio13 <Tomatio13@users.noreply.github.com>",
    syncDesktopName: true,
    artifactName: "${productName}-${version}-${arch}.${ext}",
  },
  deb: {
    // An explicit list replaces electron-builder's defaults.
    depends: [
      "libgtk-3-0",
      "libnotify4",
      "libnss3",
      "libxss1",
      "libxtst6",
      "xdg-utils",
      "libatspi2.0-0",
      "libuuid1",
      "libsecret-1-0",
      "libasound2t64 | libasound2",
      "libcups2t64 | libcups2",
      "libgbm1",
    ],
  },
  nsis: {
    oneClick: false,
    allowToChangeInstallationDirectory: true,
  },
};

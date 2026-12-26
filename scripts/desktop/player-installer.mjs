import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { hash, listFiles } from './package-desktop.mjs';
import { verifyPlayer } from './package-player.mjs';

const upgradeCode = 'BFB28F40-0EE1-4038-9539-24C155002AC9';
const exe = 'MakeNovel Player.exe';
// The original 0.0.34 uninstaller loses non-default paths. Only retire these
// shipped, content-named assets when upgrading that product in place.
const legacyAssets = [
  'index-BoMLFHIy.js', 'index-COCIGoHy.css', 'index.es-CN2x5Qwf.js',
  'initRegister-B_8R1vxG.js', 'live2dAssets-JCPCQ-R2.js',
  'runRoutePreview-D9pTTSpT.js', 'spineAssets-BDNBXFNz.js',
];
const xml = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const id = (type, name) => type + hash(name).slice(0, 24);
const fileId = name => name === exe ? 'PlayerExe' : id('F', name);

// Keep the component identity stable when rebuilding or upgrading the player.
function componentGuid(name) {
  const hex = hash(upgradeCode + '/' + name);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-8${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

export function installerSource(directory, version, files) {
  if (!/^\d+\.\d+\.\d+$/.test(version) || !files.includes(exe)) throw new Error('Expected a Windows player release.');
  const dirs = new Map();
  function directoryFor(name) {
    if (!dirs.has(name)) {
      const item = { id: name === '.' ? 'PLAYERDIR' : id('D', name), children: [], files: [] };
      if (name !== '.') directoryFor(path.posix.dirname(name)).children.push(name);
      dirs.set(name, item);
    }
    return dirs.get(name);
  }
  directoryFor('.');
  for (const name of files) if (name !== exe) directoryFor(path.posix.dirname(name)).files.push(name);
  const assets = 'resources/engine/assets';
  const [major, minor, patch] = version.split('.').map(Number);
  const retired = dirs.has(assets) && (major || minor || patch > 34)
    ? legacyAssets.filter(file => !files.includes(assets + '/' + file)) : [];
  function fileTag(file) {
    // These fonts are game assets. They are not registered as system fonts.
    const language = file.endsWith('.ttf') ? ' DefaultLanguage="0"' : '';
    return `<File Id="${fileId(file)}" Name="${xml(path.posix.basename(file))}" Source="${xml(path.join(directory, file))}"${language}/>`;
  }
  function render(name) {
    const dir = dirs.get(name);
    const basename = name === '.' ? 'MakeNovel Player' : path.posix.basename(name);
    const component = id('C', name);
    return `<Directory Id="${dir.id}" Name="${xml(basename)}">
        <Component Id="${component}" Guid="${componentGuid(name)}">
          <RegistryValue Root="HKCU" Key="Software\\MakeNovel\\Player\\Components" Name="${component}" Type="integer" Value="1" KeyPath="yes"/>
          ${dir.files.map(fileTag).join('\n          ')}
          ${name === '.' ? '<RegistryValue Root="HKCU" Key="Software\\MakeNovel\\Player" Name="InstallDir" Type="string" Value="[PLAYERDIR]"/>' : ''}
          <RemoveFolder Id="${id('R', name)}" On="uninstall"/>
        </Component>
        ${name === assets && retired.length ? `<Component Id="Retire034" Guid="${componentGuid('Retire034')}">
          <Condition>WIX_UPGRADE_DETECTED = "{${componentGuid('product/0.0.34').toUpperCase()}}" AND NOT PREVIOUSPLAYERDIR</Condition>
          <RegistryValue Root="HKCU" Key="Software\\MakeNovel\\Player\\Components" Name="Retire034" Type="integer" Value="1" KeyPath="yes"/>
          ${retired.map(file => `<RemoveFile Id="${id('Legacy', file)}" Name="${file}" On="install"/>`).join('\n          ')}
        </Component>` : ''}
        ${dir.children.map(render).join('\n')}
      </Directory>`;
  }
  return `<?xml version="1.0" encoding="utf-8"?>
<Wix xmlns="http://wixtoolset.org/schemas/v4/wxs">
  <Product Id="${componentGuid('product/' + version)}" Name="MakeNovel Player" UpgradeCode="${upgradeCode}" Version="${version}" Language="2052" Codepage="65001" Manufacturer="MakeNovel">
    <Package Compressed="yes" InstallerVersion="500" InstallScope="perUser"/>
    <MajorUpgrade DowngradeErrorMessage="已安装更新版本的 MakeNovel Player。"/>
    <MediaTemplate CompressionLevel="high" EmbedCab="yes"/>
    <Property Id="WIXUI_INSTALLDIR" Value="PLAYERDIR"/>
    <Property Id="PREVIOUSPLAYERDIR" Secure="yes">
      <RegistrySearch Id="FindInstallDir" Root="HKCU" Key="Software\\MakeNovel\\Player" Name="InstallDir" Type="raw"/>
    </Property>
    <SetProperty Id="PLAYERDIR" Value="[PREVIOUSPLAYERDIR]" After="AppSearch" Sequence="both">PREVIOUSPLAYERDIR AND (Installed OR NOT PLAYERDIR)</SetProperty>
    <Binary Id="PlayerPaths" SourceFile="player-paths.dll"/>
    <CustomAction Id="FindLegacyPlayer" BinaryKey="PlayerPaths" DllEntry="FindLegacyPlayer" Execute="immediate" Return="ignore"/>
    <CustomAction Id="CheckPlayerPaths" BinaryKey="PlayerPaths" DllEntry="CheckPlayerPaths" Execute="immediate" Return="check"/>
    <CustomAction Id="RemovePlayerFiles" BinaryKey="PlayerPaths" DllEntry="RemovePlayerFiles" Execute="deferred" Impersonate="yes" Return="ignore"/>
    <InstallUISequence>
      <Custom Action="FindLegacyPlayer" Before="CostInitialize">WIX_UPGRADE_DETECTED AND NOT PREVIOUSPLAYERDIR AND NOT PLAYERDIR</Custom>
    </InstallUISequence>
    <InstallExecuteSequence>
      <Custom Action="FindLegacyPlayer" Before="CostInitialize">WIX_UPGRADE_DETECTED AND NOT PREVIOUSPLAYERDIR AND NOT PLAYERDIR</Custom>
      <Custom Action="CheckPlayerPaths" Before="RemoveExistingProducts">NOT UPGRADINGPRODUCTCODE</Custom>
      <Custom Action="RemovePlayerFiles" Before="RemoveFiles">RemovePlayerFiles AND REMOVE="ALL" AND NOT UPGRADINGPRODUCTCODE</Custom>
    </InstallExecuteSequence>
    <UIRef Id="WixUI_InstallDir"/>
    <WixVariable Id="WixUILicenseRtf" Value="license.rtf"/>
    <Property Id="EXISTINGPACKTYPE">
      <RegistrySearch Id="CheckPackType" Root="HKCR" Key=".mnpkg" Type="raw"/>
    </Property>
    <Directory Id="TARGETDIR" Name="SourceDir">
      <Directory Id="LocalAppDataFolder">
        ${render('.')}
      </Directory>
      <Directory Id="ProgramMenuFolder"/>
    </Directory>
    <DirectoryRef Id="PLAYERDIR">
      <Component Id="OpenWith" Guid="${componentGuid('OpenWith')}">
        ${fileTag(exe)}
        <Shortcut Id="PlayerShortcut" Directory="ProgramMenuFolder" Name="MakeNovel Player" Target="[#PlayerExe]" WorkingDirectory="PLAYERDIR"/>
        <RegistryValue Root="HKCU" Key="Software\\Classes\\.mnpkg\\OpenWithProgids" Name="MakeNovel.GamePackage" Type="string" Value=""/>
        <RegistryValue Root="HKCU" Key="Software\\Classes\\MakeNovel.GamePackage" Type="string" Value="MakeNovel 作品包"/>
        <RegistryValue Root="HKCU" Key="Software\\Classes\\MakeNovel.GamePackage\\DefaultIcon" Type="string" Value="&quot;[#PlayerExe]&quot;,0"/>
        <RegistryValue Root="HKCU" Key="Software\\Classes\\MakeNovel.GamePackage\\shell\\open\\command" Type="string" Value="&quot;[#PlayerExe]&quot; &quot;%1&quot;" KeyPath="yes"/>
      </Component>
      <Component Id="DefaultType" Guid="${componentGuid('DefaultType')}">
        <Condition>NOT EXISTINGPACKTYPE OR EXISTINGPACKTYPE = "MakeNovel.GamePackage"</Condition>
        <RegistryValue Root="HKCU" Key="Software\\Classes\\.mnpkg" Type="string" Value="MakeNovel.GamePackage" KeyPath="yes"/>
      </Component>
    </DirectoryRef>
    <Feature Id="Main" Title="MakeNovel Player" Level="1">
      <ComponentRef Id="OpenWith"/>
      <ComponentRef Id="DefaultType"/>
      ${retired.length ? '<ComponentRef Id="Retire034"/>' : ''}
      ${[...dirs.keys()].map(name => `<ComponentRef Id="${id('C', name)}"/>`).join('\n      ')}
    </Feature>
  </Product>
</Wix>
`;
}

async function prepare(directory, work) {
  const { version } = await verifyPlayer(directory);
  const files = await listFiles(directory);
  const license = await fs.readFile(path.join(directory, 'resources/notices/LICENSE.MakeNovel.txt'), 'utf8');
  const text = 'MakeNovel Player ' + version + '\n\n本安装程序为当前用户安装播放器，添加开始菜单快捷方式和 .mnpkg 打开方式。卸载后会保留作品和本机进度。其他组件许可见 resources/notices。\n\n' + license;
  const rtf = text.replace(/[\\{}]/g, '\\$&').replace(/\r?\n/g, '\\par\n')
    .replace(/[^\x00-\x7f]/g, c => `\\u${(c.charCodeAt(0) << 16) >> 16}?`);
  await fs.writeFile(path.join(work, 'license.rtf'), `{\\rtf1\\ansi\\deff0{\\fonttbl{\\f0 Segoe UI;}}\\f0\\fs19 ${rtf}}`, 'ascii');
  await fs.writeFile(path.join(work, 'player.wxs'), installerSource(directory, version, files));
  await fs.writeFile(path.join(work, 'file-map.json'), JSON.stringify(Object.fromEntries(files.map(file => [fileId(file), file])), null, 2));
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  await prepare(path.resolve(process.argv[2]), path.resolve(process.argv[3]));
}

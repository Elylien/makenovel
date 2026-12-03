'use strict';
const fs = require('node:fs');
const path = require('node:path');
const net = require('node:net');
const http = require('node:http');
const { fork } = require('node:child_process');

function ensurePortFree(port) {
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', () => reject(new Error(`端口 ${port} 已被占用。请关闭使用此端口的程序后重试；MakeNovel 不会连接未知服务或自动更换存档来源。`)));
    probe.listen(port, '127.0.0.1', () => probe.close(resolve));
  });
}

function readProfileStatus(origin) {
  return new Promise((resolve, reject) => {
    const request = http.get(`${origin}/api/userData/status`, { headers: { Origin: origin } }, response => {
      let body = '';
      response.setEncoding('utf8');
      response.on('data', chunk => { body += chunk; if (body.length > 1024 * 1024) request.destroy(new Error('Unexpected service response.')); });
      response.once('end', () => {
        try {
          if (response.statusCode !== 200) throw new Error(`服务状态码 ${response.statusCode}`);
          resolve(JSON.parse(body));
        } catch (error) { reject(error); }
      });
    });
    request.once('error', reject);
    request.setTimeout(3000, () => request.destroy(new Error('服务状态核验超时。')));
  });
}

async function startBackend(config, { onExit = () => {}, manifestCli } = {}) {
  for (const required of [config.nodePath, config.backendEntry, config.bootstrap,
    path.join(config.editorDist, 'index.html'), path.join(config.backendRoot, 'assets', 'templates', 'WebGAL_Template', 'index.html')]) {
    if (!fs.existsSync(required)) throw new Error(`程序文件不完整：${required}`);
  }
  const mainSource = fs.readFileSync(config.backendEntry, 'utf8');
  if (!mainSource.includes('makenovel-backend-ready') || !mainSource.includes('LocalWsAdapter')) {
    throw new Error('后端尚未包含桌面支持。请重新构建编辑器。');
  }
  await ensurePortFree(config.port);
  fs.mkdirSync(config.authorData, { recursive: true });
  fs.mkdirSync(config.logRoot, { recursive: true });
  const logFile = path.join(config.logRoot, `backend-${new Date().toISOString().replace(/[:.]/g, '-')}.log`);
  const log = fs.createWriteStream(logFile, { flags: 'a' });
  log.on('error', error => console.error('MakeNovel backend log error:', error.message));
  const env = {
    ...process.env,
    NODE_ENV: 'production', WEBGAL_OPEN_BROWSER: '0', WEBGAL_DESKTOP_MODE: '1',
    WEBGAL_PORT: String(config.port - 1), WEBGAL_USER_DATA_ROOT: config.authorData,
    WEBGAL_EDITOR_DIST: config.editorDist, WEBGAL_LOG_ROOT: config.logRoot,
    MAKENOVEL_BACKEND_ENTRY: config.backendEntry,
    ...(manifestCli ? { WEBGAL_MANIFEST_CLI: manifestCli } : {}),
  };
  // Electron's own environment must never turn the bundled Node into another
  // application instance or inherit a caller's JavaScript injection switches.
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.NODE_OPTIONS;
  const child = fork(config.bootstrap, [], {
    execPath: config.nodePath, execArgv: [], cwd: config.backendRoot,
    env, windowsHide: true, stdio: ['ignore', 'pipe', 'pipe', 'ipc'],
  });
  child.stdout.pipe(log, { end: false });
  child.stderr.pipe(log, { end: false });
  let stopped = false;
  let exited = false;
  let ready = false;
  const exitedPromise = new Promise(resolve => {
    const finish = (code, signal) => {
      if (exited) return;
      exited = true;
      child.stdout.unpipe(log);
      child.stderr.unpipe(log);
      log.end();
      resolve({ code, signal });
      if (!stopped && ready) onExit({ code, signal, logFile });
    };
    child.once('exit', finish);
    child.once('error', () => { if (!child.pid) finish(null, 'spawn-error'); });
  });
  const stop = async () => {
    if (stopped) return exitedPromise;
    stopped = true;
    if (exited) return exitedPromise;
    if (child.connected) child.send({ type: 'makenovel-shutdown' }, () => {});
    const timer = setTimeout(() => { if (!exited) child.kill(); }, 6000);
    timer.unref();
    await exitedPromise;
    clearTimeout(timer);
  };
  try {
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => finish(new Error(`启动超时，请查看日志：${logFile}`)), 45000);
      function finish(error) {
        clearTimeout(timeout);
        child.off('message', onMessage);
        child.off('exit', onEarlyExit);
        child.off('error', onError);
        error ? reject(error) : resolve();
      }
      function onMessage(message) {
        if (message?.type === 'makenovel-backend-ready' && message.origin === config.origin) finish();
      }
      function onEarlyExit(code) { finish(new Error(`编辑服务启动失败（${code}），请查看日志：${logFile}`)); }
      function onError(error) { finish(error); }
      child.on('message', onMessage);
      child.once('exit', onEarlyExit);
      child.once('error', onError);
    });
    const status = await readProfileStatus(config.origin);
    const samePath = (left, right) => path.resolve(left).toLowerCase() === path.resolve(right).toLowerCase();
    const expectedActive = status.isPortable ? path.join(config.authorData, 'data') : config.authorData;
    if (!samePath(status.configRoot, config.authorData) || !samePath(status.activeUserDataRoot, expectedActive)) {
      throw new Error('编辑服务的数据目录与桌面配置不一致，已停止启动以保护作品。');
    }
    ready = true;
    return { child, stop, logFile, status };
  } catch (error) {
    await stop();
    throw error;
  }
}

module.exports = { ensurePortFree, readProfileStatus, startBackend };

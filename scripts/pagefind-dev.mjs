import { readdirSync } from 'node:fs';
import { extname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as pagefind from 'pagefind';

const contentRoot = resolve(fileURLToPath(new URL('../src/content/articles/', import.meta.url)));
const prefix = '/pagefind/';
const mime = {
  '.css': 'text/css',
  '.js': 'application/javascript',
  '.json': 'application/json',
  '.wasm': 'application/wasm',
};

function* articleFiles(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) yield* articleFiles(path);
    else if (entry.isFile() && entry.name.endsWith('.md')) yield path;
  }
}

function articleUrl(path) {
  const slug = relative(contentRoot, path).split(sep).join('/').replace(/\.md$/, '');
  return `/articles/${slug.split('/').map(encodeURIComponent).join('/')}/`;
}

export function pagefindDevPlugin() {
  return {
    name: 'pagefind-live-dev-index',
    apply: 'serve',
    configureServer(server) {
      let files = null;
      let version = 0;
      let dirty = true;
      let running = null;
      let timer;

      async function buildIndex() {
        const origin = server.resolvedUrls?.local?.[0] ?? server.resolvedUrls?.network?.[0];
        if (!origin) throw new Error('The development server is not listening yet.');

        const { index, errors: createErrors } = await pagefind.createIndex();
        if (createErrors.length || !index) {
          if (index) await index.deleteIndex();
          throw new Error(createErrors.join('; ') || 'Could not create index.');
        }
        try {
          let count = 0;
          for (const path of articleFiles(contentRoot)) {
            const url = articleUrl(path);
            const response = await fetch(new URL(url, origin));
            if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
            const { errors } = await index.addHTMLFile({ url, content: await response.text() });
            if (errors.length) throw new Error(`${url}: ${errors.join('; ')}`);
            count++;
          }
          const { files: output, errors } = await index.getFiles();
          if (errors.length) throw new Error(errors.join('; '));
          files = new Map(output.map(({ path, content }) => [path, content]));
          version++;
          server.ws.send({ type: 'custom', event: 'blog:pagefind-update', data: { version } });
          server.config.logger.info(`[pagefind] Indexed ${count} article(s) for development.`);
        } finally {
          await index.deleteIndex();
        }
      }

      async function rebuild() {
        if (running) return running;
        running = (async () => {
          while (dirty) {
            dirty = false;
            try {
              await buildIndex();
            } catch (error) {
              files = null;
              version++;
              server.ws.send({ type: 'custom', event: 'blog:pagefind-update', data: { version } });
              server.config.logger.error(`[pagefind] ${error instanceof Error ? error.message : String(error)}`);
            }
          }
        })().finally(() => { running = null; });
        return running;
      }

      function changed(event, path) {
        if (!['add', 'change', 'unlink'].includes(event)) return;
        const file = resolve(path);
        if (!file.startsWith(`${contentRoot}${sep}`) || !file.endsWith('.md')) return;
        dirty = true;
        clearTimeout(timer);
        timer = setTimeout(() => { void rebuild(); }, 400);
      }

      server.watcher.add(contentRoot);
      server.watcher.on('all', changed);
      server.httpServer?.on('listening', () => { void rebuild(); });
      server.httpServer?.on('close', () => {
        clearTimeout(timer);
        server.watcher.off('all', changed);
        void pagefind.close();
      });

      server.middlewares.use(async (req, res, next) => {
        const url = req.url ?? '';
        if (!url.startsWith(prefix)) return next();
        if (dirty || running) await rebuild();

        let path;
        try {
          path = decodeURIComponent(url.slice(prefix.length).split('?')[0]);
        } catch {
          res.writeHead(400).end();
          return;
        }

        res.setHeader('Cache-Control', 'no-store');
        if (path === 'version.json') {
          res.setHeader('Content-Type', 'application/json');
          res.end(JSON.stringify({ version, ready: files !== null }));
          return;
        }

        const content = files?.get(path);
        if (!content) {
          res.writeHead(files ? 404 : 503).end();
          return;
        }
        res.setHeader('Content-Type', mime[extname(path)] ?? 'application/octet-stream');
        res.end(content);
      });
    },
  };
}

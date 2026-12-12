import {copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync} from 'node:fs';
import {dirname, join} from 'node:path';

import {defineConfig, type Plugin} from 'vite';
import react from '@vitejs/plugin-react';

/**
 * GitHub Pages не умеет SPA-rewrite: любой путь без реального файла отдаётся
 * с HTTP-статусом 404. Из-за этого ссылка вида /lk/dashboard открывалась, но
 * мессенджеры и встроенные браузеры видели 404 и страницу не показывали.
 *
 * Решение: маршруты у приложения статичные (SECTIONS в src/app/navigation.ts),
 * поэтому на сборке создаём для каждого маршрута настоящую папку с index.html.
 * Тогда /lk/dashboard/index.html существует и Pages отдаёт 200.
 */
function collectRoutes(navigationSource: string): string[] {
    const routes = new Set<string>(['/login']);

    let sectionPath: string | null = null;
    let inSubsections = false;

    for (const line of navigationSource.split('\n')) {
        const pathMatch = line.match(/path:\s*'(\/[^']*)'/);

        if (pathMatch && !inSubsections) {
            sectionPath = pathMatch[1];
            routes.add(sectionPath);
            continue;
        }

        if (/subsections:\s*\[/.test(line)) {
            inSubsections = true;
            continue;
        }

        if (inSubsections) {
            if (/^\s*\],?\s*$/.test(line)) {
                inSubsections = false;
                continue;
            }

            const idMatch = line.match(/\{\s*id:\s*'([^']+)'/);

            if (idMatch && sectionPath) {
                routes.add(`${sectionPath}/${idMatch[1]}`);
            }
        }
    }

    return [...routes].sort();
}

function routeShells(): Plugin {
    let outDir = 'dist';
    let root = process.cwd();

    return {
        name: 'route-shells',
        apply: 'build',
        configResolved(config) {
            outDir = config.build.outDir;
            root = config.root;
        },
        closeBundle() {
            const indexPath = join(outDir, 'index.html');

            if (!existsSync(indexPath)) {
                return;
            }

            const routes = collectRoutes(
                readFileSync(join(root, 'src/app/navigation.ts'), 'utf8'),
            );

            for (const route of routes) {
                const file = join(outDir, route, 'index.html');
                mkdirSync(dirname(file), {recursive: true});
                copyFileSync(indexPath, file);
            }

            // Неизвестные пути: Pages отдаст этот файл со статусом 404,
            // скрипт уводит пользователя на корень приложения.
            writeFileSync(join(outDir, '404.html'), notFoundPage());

            console.log(`route-shells: создано ${routes.length} маршрутов`);
        },
    };
}

function notFoundPage() {
    return `<!doctype html>
<html lang="ru">
  <head>
    <meta charset="UTF-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1.0" />
    <title>Личный кабинет обучающегося — МАУ</title>
    <script>
      // Старые ссылки вида /lk/#/study/gradebook -> /lk/study/gradebook.
      if (window.location.hash.indexOf('#/') === 0) {
        window.location.replace(
          '/lk/' + window.location.hash.slice(2) + window.location.search,
        );
      } else {
        window.location.replace('/lk/');
      }
    </script>
  </head>
  <body>
    <p>Перенаправление… <a href="/lk/">Открыть личный кабинет</a></p>
  </body>
</html>
`;
}

export default defineConfig({
    // Репозиторий называется lk, поэтому сайт живёт по адресу /lk/.
    base: '/lk/',
    plugins: [react(), routeShells()],
    server: {
        port: 5173,
        host: true,
    },
});

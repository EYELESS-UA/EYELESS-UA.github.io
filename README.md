# Raven Team — сайт

Статичний сайт для GitHub Pages. Сторінки генерує `build.js` із файлів у `content/`.

## Як оновити контент

1. Відредагуйте `content/games.json`, `news.json`, `donors.json` або `site.json`.
2. Запустіть `node build.js` (потрібен Node 18+, залежностей немає).
3. Закомітьте зміни разом зі згенерованими файлами (`index.html`, `games/`, `news/`, `sitemap.xml`…).

Обкладинки лежать у `assets/covers/` (назва = `slug` гри, формат WebP), зображення новин — у `assets/news/`.
Статуси гри: `ready`, `progress`, `frozen`, `planned`.

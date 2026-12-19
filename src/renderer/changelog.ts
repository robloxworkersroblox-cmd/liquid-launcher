// Patch notes shown in "What's new" (after an update) and Settings → Patch notes.
// Plain browser script loaded before renderer.js. Newest version first.
// When releasing: add an entry here, then use the English lines for the GitHub release notes.

interface ChangelogEntry {
  version: string;
  date: string; // YYYY-MM-DD
  notes: Record<string, string[]>; // language code -> lines
}

const CHANGELOG: ChangelogEntry[] = [
  {
    version: "1.5.0",
    date: "2026-12-19",
    notes: {
      en: [
        "Fewer buttons: instance options, the mods toolbar and extra sidebar tiles fold away behind ⋯ / More, and remember if you left them open",
        "Smoother motion: groups slide open, buttons and tabs spring when pressed, every tab fades in",
      ],
      ru: [
        "Меньше кнопок: действия сборки, панель модов и лишние плитки слева прячутся за ⋯ / Ещё и запоминают, открыты ли они",
        "Плавнее: группы плавно раскрываются, кнопки и вкладки пружинят при нажатии, все вкладки появляются плавно",
      ],
    },
  },
  {
    version: "1.4.1",
    date: "2026-12-17",
    notes: {
      en: ["Fixed: after an update the launcher could start without showing its window"],
      ru: ["Исправлено: после обновления лаунчер мог запуститься без окна"],
    },
  },
  {
    version: "1.4.0",
    date: "2026-12-17",
    notes: {
      en: [
        "⚔️ PvP tab: ready-made packs for PvP performance, PvP tools and visuals (incl. Enough Visuals)",
        "🌍 Worlds tab: back up worlds in one click (or before every game) and restore them; download maps",
        "🗂 Mod profiles: save sets of mods and switch between them in one click",
        "★ Favourite mods: star mods in the Catalog and install them anywhere",
        "🎮 Games on your network show up on Home; invite links to join a server",
        "Saved nicknames, a profile page (click your avatar) and 7 new colours incl. Sunset, Ocean and Aurora",
        "Faster launches: game files that were already checked aren't checked again",
      ],
      ru: [
        "⚔️ Вкладка PvP: готовые наборы для производительности, PvP-инструментов и визуала (вкл. Enough Visuals)",
        "🌍 Вкладка «Миры»: резервные копии в один клик (или перед каждой игрой) и восстановление; скачивание карт",
        "🗂 Профили модов: сохраняйте наборы модов и переключайтесь в один клик",
        "★ Избранные моды: отмечайте моды в Каталоге и ставьте их куда угодно",
        "🎮 Игры в вашей сети на Главной; ссылки-приглашения на сервер",
        "Сохранённые ники, страница профиля (нажмите на аватар) и 7 новых цветов: Закат, Океан, Сияние и другие",
        "Быстрее запуск: уже проверенные файлы игры не проверяются заново",
      ],
    },
  },
  {
    version: "1.3.2",
    date: "2026-12-17",
    notes: {
      en: ["Settings: the ✕ sits in its own header and no longer covers the settings when you scroll"],
      ru: ["Настройки: ✕ теперь в отдельной шапке и не перекрывает настройки при прокрутке"],
    },
  },
  {
    version: "1.3.1",
    date: "2026-12-15",
    notes: {
      en: [
        "The launcher opens maximized, like a normal app window, and remembers its size",
        "No more white frame: a dark title bar (light in light mode) with the launcher's name",
      ],
      ru: [
        "Лаунчер открывается развёрнутым, как обычное окно, и запоминает размер",
        "Больше нет белой рамки: тёмная полоса заголовка (светлая в светлой теме) с названием лаунчера",
      ],
    },
  },
  {
    version: "1.3.0",
    date: "2026-12-15",
    notes: {
      en: [
        "💥 Crash helper: when Minecraft crashes, the launcher explains why in plain words and offers a one-click fix",
        "📤 Share: save an instance as a modpack file your friend can open to get the same setup",
        "☀️ Light mode (Settings → Appearance), and you can switch back to dark any time",
        "Interface size slider in Settings",
        "Even smoother animations: windows glide in and out, lists cascade in",
      ],
      ru: [
        "💥 Помощник при вылетах: лаунчер объясняет причину простыми словами и предлагает исправить в один клик",
        "📤 Поделиться: сохраните сборку как файл модпака, друг откроет его и получит то же самое",
        "☀️ Светлая тема (Настройки → Оформление), вернуть тёмную можно в любой момент",
        "Ползунок размера интерфейса в Настройках",
        "Ещё более плавные анимации: окна плавно появляются и исчезают, списки выезжают по очереди",
      ],
    },
  },
  {
    version: "1.2.0",
    date: "2026-12-15",
    notes: {
      en: [
        "🏠 Home: jump back into your recent instances and read the latest Minecraft news",
        "Mod details: click a mod in the Catalog for its pictures, description and author",
        "Categories in the Catalog (Adventure, Technology, Magic, Performance…)",
        "Select many mods at once to turn on, turn off, update or remove them",
        "Little pop-up notifications, and right-click menus on instances",
        "Glassier glass everywhere",
      ],
      ru: [
        "🏠 Главная: быстрый запуск недавних сборок и свежие новости Minecraft",
        "Страница мода: нажмите на мод в Каталоге — картинки, описание и автор",
        "Категории в Каталоге (Приключения, Техника, Магия, Производительность…)",
        "Выбор нескольких модов сразу: включить, выключить, обновить или удалить",
        "Всплывающие уведомления и меню по правой кнопке на сборках",
        "Ещё более стеклянное стекло",
      ],
    },
  },
  {
    version: "1.1.0",
    date: "2026-12-15",
    notes: {
      en: [
        "🛟 Safe mode: play once with every mod turned off, to check if a mod is causing trouble",
        "Copy instance: duplicate an instance (worlds optional) to try new mods safely",
        "Smoother animations: windows, pages and tabs slide in like iOS",
      ],
      ru: [
        "🛟 Безопасный режим: запустить игру один раз без модов, чтобы проверить, не мод ли виноват",
        "Копирование сборки: дубликат сборки (миры по желанию), чтобы спокойно пробовать новые моды",
        "Плавные анимации: окна, страницы и вкладки появляются как в iOS",
      ],
    },
  },
  {
    version: "1.0.2",
    date: "2026-12-15",
    notes: {
      en: ["Switches in Settings now look and move exactly like iOS switches"],
      ru: ["Переключатели в Настройках теперь выглядят и двигаются точно как в iOS"],
    },
  },
  {
    version: "1.0.1",
    date: "2026-12-15",
    notes: {
      en: ["Settings has a ✕ in the top-right corner to close it", "Instances no longer have icons in the sidebar"],
      ru: ["В Настройках появился ✕ в правом верхнем углу, чтобы закрыть их", "У сборок в боковой панели больше нет иконок"],
    },
  },
  {
    version: "1.0.0",
    date: "2026-12-15",
    notes: {
      en: [
        "The window opens much bigger, and the sidebar buttons are compact tiles",
        "Themes: pick an accent colour (green, blue, purple, pink, orange) and a lively, calm or still background in Settings",
                "Play time: see how long you've played each instance",
        "Auto-update mods before playing (Edit → Advanced, per instance)",
        "Repair game files: fixes a game that won't start (Edit → Repair)",
      ],
      ru: [
        "Окно открывается намного больше, а кнопки слева стали компактными плитками",
        "Темы: цвет акцента (зелёный, синий, фиолетовый, розовый, оранжевый) и живой, спокойный или неподвижный фон в Настройках",
                "Время в игре: видно, сколько вы играли в каждой сборке",
        "Автообновление модов перед игрой (Изменить → Дополнительно, для каждой сборки)",
        "Починка файлов игры: помогает, если игра не запускается (Изменить → Починить)",
      ],
    },
  },
  {
    version: "0.9.3",
    date: "2026-12-15",
    notes: {
      en: ["Installing a modpack from a file is marked BETA and asks before it starts"],
      ru: ["Установка модпака из файла отмечена как BETA и спрашивает подтверждение перед началом"],
    },
  },
  {
    version: "0.9.2",
    date: "2026-12-15",
    notes: {
      en: [
        "CurseForge modpacks: files only allowed on curseforge.com are now taken from Modrinth when the same mod is there",
        "For the rest: one \"Open all pages\" button, and the launcher picks each download up from your Downloads folder and puts it in place by itself",
      ],
      ru: [
        "Модпаки CurseForge: файлы, которые можно скачать только на curseforge.com, теперь берутся с Modrinth, если там есть тот же мод",
        "Для остальных: кнопка «Открыть все страницы», а лаунчер сам находит скачанные файлы в папке «Загрузки» и кладёт их куда нужно",
      ],
    },
  },
  {
    version: "0.9.1",
    date: "2026-12-15",
    notes: {
      en: ["\"Boost FPS\" is now called 🥔 Potato mode"],
      ru: ["«Больше FPS» теперь называется 🥔 Режим картошки"],
    },
  },
  {
    version: "0.9.0",
    date: "2026-12-15",
    notes: {
      en: [
        "CurseForge modpacks (.zip) now install: open the file with Liquid Launcher or use Modpacks → Import modpack file",
        "⚡ Boost FPS: one click adds the best performance mods for the instance (Sodium, Lithium, FerriteCore…) and sets memory for your PC",
        "Screenshots: every in-game screenshot in one gallery, with copy, show in folder and delete",
        "Skin: a 3D preview of your skin; choose a skin file or copy one from any player's name",
        "Mod check: fewer false alarms with multi-loader mods and big modpacks",
      ],
      ru: [
        "Модпаки CurseForge (.zip) теперь устанавливаются: откройте файл с помощью Liquid Launcher или Модпаки → Импорт файла модпака",
        "⚡ Больше FPS: одна кнопка добавляет лучшие моды для производительности (Sodium, Lithium, FerriteCore…) и настраивает память под ваш ПК",
        "Скриншоты: все игровые скриншоты в одной галерее — копировать, показать в папке, удалить",
        "Скин: 3D-просмотр скина; выберите файл или скопируйте скин по нику любого игрока",
        "Проверка модов: меньше ложных предупреждений для мультизагрузочных модов и больших модпаков",
      ],
    },
  },
  {
    version: "0.8.0",
    date: "2026-12-15",
    notes: {
      en: [
        "Install mods without touching folders: right-click a .jar, .zip or .mrpack → Open with → Liquid Launcher, then pick the instance",
        "The instance list shows which instances a mod works in (right loader and Minecraft version)",
        "Before playing, the launcher checks your mods: wrong loader, wrong Minecraft version or missing required mods",
        "\"Fix and play\" downloads the right versions and the missing mods; mods with no working version are turned off, not deleted",
      ],
      ru: [
        "Моды без возни с папками: правый клик по .jar, .zip или .mrpack → Открыть с помощью → Liquid Launcher, затем выберите сборку",
        "В списке сборок видно, где мод будет работать (нужный загрузчик и версия Minecraft)",
        "Перед запуском лаунчер проверяет моды: не тот загрузчик, не та версия Minecraft или не хватает нужных модов",
        "«Исправить и играть» скачает подходящие версии и недостающие моды; моды без рабочей версии выключаются, а не удаляются",
      ],
    },
  },
  {
    version: "0.7.1",
    date: "2026-12-15",
    notes: {
      en: [
        "CurseForge: the author's name and the CurseForge badge now link to the official project page",
        "CurseForge: if an author only allows downloads on curseforge.com, the official page opens in your browser (also for dependencies)",
        "CurseForge: mod names, versions and icons are no longer saved; they're loaded live from CurseForge",
      ],
      ru: [
        "CurseForge: имя автора и значок CurseForge теперь ведут на официальную страницу проекта",
        "CurseForge: если автор разрешает скачивание только на curseforge.com, официальная страница открывается в браузере (и для зависимостей)",
        "CurseForge: названия, версии и иконки модов больше не сохраняются — они загружаются с CurseForge при показе",
      ],
    },
  },
  {
    version: "0.7.0",
    date: "2026-12-15",
    notes: {
      en: [
        "CurseForge in the Catalog: install CurseForge mods, resource packs and shaders next to Modrinth ones",
        "Each Catalog result shows whether it comes from Modrinth or CurseForge; duplicates are shown once",
        "CurseForge installs pick the right file for your version and loader, with dependencies and update checks",
        "If a mod's author only allows downloads on curseforge.com, the launcher offers to open its page",
      ],
      ru: [
        "CurseForge в каталоге: моды, ресурспаки и шейдеры с CurseForge рядом с Modrinth",
        "У каждого результата видно, откуда он — Modrinth или CurseForge; повторы показываются один раз",
        "Установка с CurseForge выбирает файл под вашу версию и загрузчик, с зависимостями и проверкой обновлений",
        "Если автор разрешает скачивание только на curseforge.com, лаунчер предложит открыть страницу",
      ],
    },
  },
  {
    version: "0.6.0",
    date: "2026-12-14",
    notes: {
      en: [
        "Servers: save your favourite servers and see whether they're online, the player count and ping",
        "Play a server in one click: the game starts and joins it straight away",
        "Discord status: show what you're playing on your Discord profile (switch in Settings)",
        "\"Browse Modrinth\" is now simply \"Catalog\"",
      ],
      ru: [
        "Серверы: сохраняйте любимые серверы и смотрите, онлайн ли они, сколько игроков и какой пинг",
        "Игра на сервере в один клик: игра запускается и сразу подключается к нему",
        "Статус в Discord: показывайте в профиле Discord, во что вы играете (переключатель в настройках)",
        "«Каталог Modrinth» теперь называется просто «Каталог»",
      ],
    },
  },
  {
    version: "0.5.0",
    date: "2026-12-14",
    notes: {
      en: [
        "Modpacks: browse Modrinth modpacks and install one as a ready-to-play instance, or import a .mrpack file",
        "Resource packs and Shaders tabs next to Mods, with search, one-click install, updates and on/off switches",
        "Shaders tab offers to install Iris (or Oculus on Forge) when it's missing",
        "Patch notes: see what changed in Settings, and a \"What's new\" window after each update",
        "The update popup now shows what's new before you install",
      ],
      ru: [
        "Модпаки: каталог модпаков Modrinth — установка в виде готовой сборки или импорт файла .mrpack",
        "Вкладки «Ресурспаки» и «Шейдеры» рядом с модами: поиск, установка в один клик, обновления и переключатели",
        "Во вкладке шейдеров лаунчер предложит установить Iris (или Oculus для Forge), если его нет",
        "Список изменений в настройках и окно «Что нового» после каждого обновления",
        "Окно обновления теперь показывает, что нового, ещё до установки",
      ],
    },
  },
  {
    version: "0.4.0",
    date: "2026-12-14",
    notes: {
      en: [
        "Fixed: text fields (like an instance's name) sometimes stopped taking typing until the window was reloaded",
        "New Settings: language, snapshots, minimize while playing, memory slider, Java picker, accounts, check for updates",
        "Interface in English and Russian",
        "Press and hold a button: the glass lifts into a glowing lens that follows your cursor",
        "Delete, Remove and Sign out ask in a glass dialog inside the launcher",
      ],
      ru: [
        "Исправлено: поля ввода (например, название сборки) иногда переставали принимать текст до перезагрузки окна",
        "Новые настройки: язык, снапшоты, сворачивание во время игры, ползунок памяти, выбор Java, аккаунты, проверка обновлений",
        "Интерфейс на английском и русском",
        "Зажмите кнопку — стекло поднимается в светящуюся линзу, которая следует за курсором",
        "Удаление и выход из аккаунта подтверждаются в стеклянном окне внутри лаунчера",
      ],
    },
  },
  {
    version: "0.3.3",
    date: "2026-12-14",
    notes: {
      en: ["Clearer Microsoft sign-in: no developer setup or web addresses shown to players"],
      ru: ["Понятнее вход через Microsoft: игрокам больше не показываются настройки для разработчика и веб-адреса"],
    },
  },
  {
    version: "0.3.2",
    date: "2026-12-14",
    notes: {
      en: ["Softer, deeper, clickier glass buttons with a light ripple and spring-back"],
      ru: ["Более мягкие, объёмные и «кликабельные» стеклянные кнопки с волной света и пружинящим возвратом"],
    },
  },
  {
    version: "0.3.1",
    date: "2026-12-14",
    notes: {
      en: ["iOS-style Liquid Glass buttons, segmented tabs and switches"],
      ru: ["Кнопки, вкладки и переключатели в стиле iOS Liquid Glass"],
    },
  },
  {
    version: "0.3.0",
    date: "2026-12-14",
    notes: {
      en: [
        "First public release",
        "Install and play any Minecraft: Java Edition version, with Mojang's Java downloaded automatically",
        "Instances with Fabric, Quilt, Forge or NeoForge, and a Modrinth mod browser",
        "Offline nickname or Microsoft account, and automatic launcher updates",
      ],
      ru: [
        "Первый публичный выпуск",
        "Установка и запуск любой версии Minecraft: Java Edition, Java от Mojang скачивается автоматически",
        "Сборки с Fabric, Quilt, Forge или NeoForge и каталог модов Modrinth",
        "Офлайн-никнейм или аккаунт Microsoft и автоматические обновления лаунчера",
      ],
    },
  },
];

/** Compares "1.2.3" style versions: negative if a < b. */
function compareVersions(a: string, b: string): number {
  const pa = a.split(".").map(Number);
  const pb = b.split(".").map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] ?? 0) - (pb[i] ?? 0);
    if (d) return d;
  }
  return 0;
}

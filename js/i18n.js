// Interface language. English is written in the markup and the code; other languages are a
// dictionary keyed by the English text. The markup is translated once, before app.js runs;
// text made by the code goes through t(). A missing entry shows the English, never a blank.
// Placeholders: t("Page {i} of {n}", { i, n }). Counts: tn(n, "{n} piece", "{n} pieces"), where
// a language's entry for the plural key lists its forms (Russian has three).
"use strict";
window.PP = window.PP || {};

PP.i18n = (() => {
  const RU = {
    // ---- arrange pages
    "Put pages together": "Собрать листы",
    "Cancel": "Отмена",
    "Done": "Готово",
    "Pages": "Листы",
    "Columns": "Столбцы",
    "Rows": "Ряды",
    "Empty spots first": "Пустые места в начале",
    "Turn pages": "Повернуть листы",
    "Order": "Порядок",
    "Reverse columns": "Столбцы наоборот",
    "Reverse rows": "Ряды наоборот",
    "Page labels": "Метки на листах",
    "By labels A1, B2…": "По меткам A1, B2…",
    "Trim each edge": "Обрезать края",
    "Side to side": "Влево-вправо",
    "Up and down": "Вверх-вниз",
    "Gaps": "Щели",
    "Join lines": "Дорисовать линии",
    "Zoom in": "Крупнее",
    "Zoom out": "Мельче",
    "Fit": "Целиком",
    "Fit the whole sheet": "Показать весь лист",
    "Put each page where its label says: A1, A2, B1…": "Разложить листы по их меткам: A1, A2, B1…",
    "Side to side, mm": "Влево-вправо, мм",
    "Up and down, mm": "Вверх-вниз, мм",
    "Draw lines on across small gaps between pages": "Дорисовать линии через узкие щели между листами",
    "Row by row →": "По рядам →",
    "Column by column ↓": "По столбцам ↓",
    "mixed": "разная",
    "{n} pages · {w} × {h} cm": "Листов: {n} · {w} × {h} см",
    " · {n} lines joined": " · дорисовано линий: {n}",
    "placed by labels, letters are rows (press again to swap)": "разложено по меткам, буквы — ряды (нажмите ещё раз, чтобы поменять)",
    "placed by labels, letters are columns (press again to swap)": "разложено по меткам, буквы — столбцы (нажмите ещё раз, чтобы поменять)",
    " · {n} pages without a label left out": " · без метки, не вошли: {n}",
    "Only {got} of {n} pages have a label like A1": "Метка вида A1 есть только на {got} листах из {n}",
    "No labels like A1 found on the pages (they may be drawn as shapes, not text)": "Меток вида A1 на листах нет (возможно, они нарисованы, а не написаны текстом)",
    "The labels don't make a sensible grid": "По меткам не получается разумная сетка",
    "Two pages are labelled {label}": "Два листа с меткой {label}",

    // ---- mark the pieces
    "Mark the pieces": "Отметить детали",
    "Tool": "Инструмент",
    "Tap a piece": "Тап по детали",
    "Draw round": "Обвести",
    "Close gaps up to": "Закрывать разрывы до",
    "All at once": "Все сразу",
    "Find all pieces": "Найти все детали",
    "Clear": "Очистить",
    "Tap inside each piece you want. If a tap takes too little, raise Close gaps; if two pieces join up, lower it, or draw round.":
      "Тапните внутри каждой нужной детали. Если захватилось слишком мало, увеличьте «Закрывать разрывы»; если две детали слились, уменьшите или обведите вручную.",
    "Tap inside a piece to take it; tap a marked piece to let it go": "Тап внутри детали отмечает её; тап по отмеченной снимает отметку",
    "Draw round a piece the finder can't close": "Обвести деталь, которую поиск не может замкнуть",
    "Smaller": "Меньше",
    "Bigger": "Больше",
    "Reading the sheet…": "Читаю лист…",
    "No pieces yet": "Деталей пока нет",
    "{n} pieces": ["{n} деталь", "{n} детали", "{n} деталей"],
    "No closed outline there: draw round it, or raise Close gaps": "Здесь нет замкнутого контура: обведите вручную или увеличьте «Закрывать разрывы»",

    // ---- warnings, photo
    "Screen size changed": "Размер экрана изменился",
    "Sizes on the table may be wrong.": "Размеры на столе могут быть неверными.",
    "Recalibrate": "Откалибровать заново",
    "Width and height look swapped: the mat is set to {w} × {h}, but the corners make a {h} × {w} shape. Pieces will come out stretched.":
      "Похоже, ширина и высота перепутаны: задано {w} × {h}, а углы стоят как у {h} × {w}. Детали получатся вытянутыми.",
    "Change to {w} × {h}": "Поменять на {w} × {h}",
    "Go full screen": "Во весь экран",
    "Not now": "Не сейчас",
    "Take the photo now · click or press a key to come back": "Фотографируйте · клик или любая клавиша — назад",
    "Undo tap": "Отменить тап",
    "Use these corners": "Взять эти углы",
    "top-left": "верх-лево",
    "top-right": "верх-право",
    "bottom-right": "низ-право",
    "bottom-left": "низ-лево",
    "Hide dots": "Скрыть точки",
    "Show dots": "Показать точки",
    "Corners must stay in order: top-left, top-right, bottom-right, bottom-left.": "Углы должны идти по порядку: верх-лево, верх-право, низ-право, низ-лево.",
    "“{name}” was made at {was}; this window is {now}. Match that first, or re-check the corners.": "«{name}» сделан при {was}, а это окно {now}. Сначала сделайте так же или перепроверьте углы.",
    " full screen": " во весь экран",
    " window": " в окне",
    "The camera didn't start. Allow it for this page, or use the camera app with a second phone and “Choose photo”.": "Камера не включилась. Разрешите её для этой страницы или снимите вторым телефоном и нажмите «Выбрать фото».",
    "Couldn't see all 6 dots. Turn the room light on, step back so the whole mat is in view, and try again.": "Видны не все 6 точек. Включите свет, отойдите, чтобы в кадр попал весь коврик, и попробуйте снова.",
    "Point the phone at the table so every dot is in view, and hold still · {n} of 6 dots seen · tap to stop": "Наведите телефон на стол, чтобы были видны все точки, и не двигайтесь · видно {n} из 6 · тап — стоп",
    "Couldn't open that photo. Try a JPEG or PNG.": "Не получилось открыть фото. Попробуйте JPEG или PNG.",
    "Found the 6 dots. Now tap the 4 corners of the grid area, in any order. Drag a point to fine-tune it.": "Все 6 точек найдены. Теперь тапните 4 угла сетки в любом порядке. Точку можно подвинуть.",
    "Found {n} bright spots, need the 6 dots. Retake it with every dot on the table and the room light on.":
      ["Найдено {n} светлое пятно, а нужно 6 точек. Переснимите так, чтобы все точки были на столе, при включённом свете.",
       "Найдено {n} светлых пятна, а нужно 6 точек. Переснимите так, чтобы все точки были на столе, при включённом свете.",
       "Найдено {n} светлых пятен, а нужно 6 точек. Переснимите так, чтобы все точки были на столе, при включённом свете."],
    "Something else bright is in the photo (a lamp, a window, glare), so the dots can't be told apart. Retake it without that.": "На фото есть что-то ещё яркое (лампа, окно, блик), и точки не различить. Переснимите без этого.",
    "Those taps don't make a usable shape on the screen. Check each point sits on a grid corner.": "Из этих тапов не получается нормальная фигура. Проверьте, что каждая точка стоит на углу сетки.",
    "Corners set from the photo. Check them on the mat, nudge if needed, then Save.": "Углы заданы по фото. Проверьте их на коврике, поправьте, если нужно, и сохраните.",
    " Some corners are off the screen: the projection doesn't reach the whole mat.": " Некоторые углы за экраном: проекция не покрывает весь коврик.",
    "The dots were shown at {was}; this window is {now}. Show the dots and take the photo again at this size.": "Точки показывались при {was}, а это окно {now}. Покажите точки и переснимите при этом размере.",
    "Calibrated at {was}, now {now}.": "Калибровка при {was}, сейчас {now}.",
    " Sizes on the table are not reliable.": " Размерам на столе доверять нельзя.",
    "{a} ↔ {b} is {mm} mm too long: move both in along it about {px} px each. ": "{a} ↔ {b} длиннее на {mm} мм: сдвиньте обе точки внутрь вдоль линии примерно на {px} px. ",
    "{a} ↔ {b} is {mm} mm too short: move both out along it about {px} px each. ": "{a} ↔ {b} короче на {mm} мм: сдвиньте обе точки наружу вдоль линии примерно на {px} px. ",
    "Top-left": "Верх-лево",
    "Both diagonals match: the corners are square.": "Обе диагонали совпали: углы прямые.",
    "10 cm? recalibrate": "10 см? откалибруйте",
    "10 cm": "10 см",
    "cm": "см",
    "mm": "мм",
    "in": "дюйм",
    " cm": " см",
    " in": " дюйм",
    "The browser blocked the new window. Allow pop-ups for this page and try again.": "Браузер не дал открыть окно. Разрешите всплывающие окна для этой страницы и попробуйте снова.",

    // ---- rail
    "Calibrate": "Настройка",          // "Калибровка" is too wide for the rail
    "Project": "Проекция",
    "Mat": "Коврик",
    "Photo": "Фото",
    "Corners": "Углы",
    "Lens": "Линза",
    "Square": "Квадрат",
    "Setups": "Наборы",
    "Open": "Открыть",
    "Layers": "Слои",
    "Move": "Двигать",
    "Measure": "Мерить",
    "Pieces": "Детали",
    "Hide": "Скрыть",
    "Map": "Карта",
    "Lines": "Линии",
    "Helpers": "Сетка",
    "Full": "Экран",
    "Blank": "Темно",
    "Save": "Сохранить",
    "About": "Инфо",
    "Window": "Окно",
    "Dock": "Вернуть",
    "Show controls (H)": "Показать панель (H)",
    "Tools": "Инструменты",
    "Drag to move the panel": "Тяните, чтобы переместить панель",
    "Step 1: calibrate the table": "Шаг 1: откалибровать стол",
    "Step 2: project a pattern": "Шаг 2: проецировать выкройку",
    "Undo (Ctrl+Z / ⌘Z)": "Отменить (Ctrl+Z / ⌘Z)",
    "Redo (Ctrl+Shift+Z / ⇧⌘Z)": "Повторить (Ctrl+Shift+Z / ⇧⌘Z)",
    "Undo": "Отменить",
    "Redo": "Повторить",
    "Full screen": "Во весь экран",
    "Blank the projection (B)": "Погасить проекцию (B)",
    "Save calibration": "Сохранить калибровку",
    "Cancel calibration": "Отменить калибровку",
    "Move the controls to their own window, e.g. on the laptop screen": "Вынести панель в отдельное окно, например на экран ноутбука",
    "Put the controls back on the projection": "Вернуть панель на проекцию",
    "Hide the panel (H)": "Скрыть панель (H)",
    "Close": "Закрыть",
    "Close panel": "Закрыть панель",

    // ---- calibration
    "Grid area of your cutting mat": "Сетка на раскройном коврике",
    "Width": "Ширина",
    "Height": "Высота",
    "Unit": "Единицы",
    "Measure between two printed grid lines you can see, not the mat edge.": "Мерьте между видимыми линиями сетки, а не по краю коврика.",
    "A4 sheet ↔︎": "Лист A4 ↔︎",
    "A4 sheet ↕︎": "Лист A4 ↕︎",
    "An A4 sheet lying wide: 29.7 × 21 cm": "Лист A4 лёжа: 29,7 × 21 см",
    "An A4 sheet standing tall: 21 × 29.7 cm": "Лист A4 стоя: 21 × 29,7 см",
    "No mat? Lay an A4 sheet in the middle of the table and drag the 4 corners onto its corners.": "Нет коврика? Положите лист A4 посередине стола и перетащите 4 угла на его углы.",
    "From a photo (optional)": "По фото (необязательно)",
    "Room light on, lens off. The projector shows 6 white dots; photograph the whole mat with every dot on the table, from any side, then tap the 4 corners of the grid area. On a phone wired to the projector use “Take photo here”. With a second camera: “Show dots”, take the photo, then “Choose photo”.":
      "Свет включён, крышка объектива снята. Проектор покажет 6 белых точек: сфотографируйте весь коврик так, чтобы все точки были на столе, с любой стороны, затем тапните 4 угла сетки. Если телефон подключён к проектору, нажмите «Снять здесь». Со второй камерой: «Показать точки», сфотографируйте, затем «Выбрать фото».",
    "Take photo here": "Снять здесь",
    "One phone: the dots stay on while this page takes the photo": "Один телефон: точки остаются на экране, пока эта страница снимает",
    "Choose photo": "Выбрать фото",
    "The photo stays on this computer.": "Фото остаётся на этом компьютере.",
    "Match the corners": "Совместите углы",
    "Go full screen first. Drag the 4 red targets onto the corners of that area on the mat.": "Сначала включите полный экран. Перетащите 4 красные мишени на углы этой области на коврике.",
    "picks a corner, arrows move it 1 px (": "выбирает угол, стрелки двигают на 1 px (",
    "10 px).": "10 px).",
    "Reset corners": "Сбросить углы",
    "Lens (only if straight lines bend)": "Линза (только если прямые изгибаются)",
    "Lens correction": "Поправка на линзу",
    "Lens centre height": "Высота центра линзы",
    "Bend": "Изгиб",
    "off": "выкл",
    "Off": "Выкл",
    "Centre": "Центр",
    "Set the corners first. Then move “Bend” until the grid's middle lines follow the mat's lines; if only one side bends, move “Centre” toward it.": "Сначала задайте углы. Потом двигайте «Изгиб», пока средние линии сетки не лягут на линии коврика; если изгибается только одна сторона, сдвиньте к ней «Центр».",
    "Check it's square": "Проверка прямых углов",
    "Measure both dashed diagonals on the table. Each should be": "Измерьте обе пунктирные диагонали на столе. Каждая должна быть",
    "top-left ↔ bottom-right": "верх-лево ↔ низ-право",
    "Diagonal top-left to bottom-right": "Диагональ из верхнего левого в нижний правый",
    "top-right ↔ bottom-left": "верх-право ↔ низ-лево",
    "Diagonal top-right to bottom-left": "Диагональ из верхнего правого в нижний левый",
    "Saved setups": "Сохранённые наборы",
    "Saved setup": "Сохранённый набор",
    "Use": "Взять",
    "Delete setup": "Удалить набор",
    "Save as": "Сохранить как",
    "Setup name": "Название набора",
    "Name, e.g. Dining table": "Название, например «Обеденный стол»",
    "One per table or projector position. “Use” loads it here; check it, then Save.": "По одному на стол или положение проектора. «Взять» загружает набор; проверьте и сохраните.",

    // ---- open, pages, layers
    "Drop a PDF pattern here": "Перетащите сюда PDF выкройки",
    "or click to choose": "или нажмите, чтобы выбрать",
    "Your patterns": "Ваши выкройки",
    "Opened {when}": "Открыта {when}",
    "Remove from this browser": "Убрать из этого браузера",
    "Saved patterns need the browser's storage, which is off here. Use plts.app/projector or run a local server to keep your patterns.": "Чтобы сохранять выкройки, нужно хранилище браузера, а здесь оно выключено. Откройте plts.app/projector или запустите локальный сервер.",
    "Opening {name}…": "Открываю {name}…",
    "Could not open this PDF: {err}": "Не получилось открыть PDF: {err}",
    "Rendering…": "Рисую…",
    "Page size {w} × {h} cm": "Размер листа {w} × {h} см",
    "All {n} pages, joined": "Все {n} стр., склеенные",
    "Page {i} of {n}": "Страница {i} из {n}",
    "Page": "Страница",
    "Join pages": "Склейка листов",
    "Trim, mm": "Обрезка, мм",
    "same on all sides": "одинаково со всех сторон",
    "Overlap, mm": "Нахлёст, мм",
    "Join lines across small gaps between pages": "Дорисовывать линии через узкие щели между листами",
    "⊞ Arrange pages…": "⊞ Собрать листы…",
    "Raise the trim until lines meet across the joins. If the pattern says to overlap pages, trim the outer margin and set the overlap instead. Use 0 or x in Pages for an empty spot, e.g.": "Увеличивайте обрезку, пока линии не сойдутся на стыках. Если в выкройке листы кладутся внахлёст, обрежьте внешнее поле и задайте нахлёст. Пустое место в «Листах» — 0 или x, например",
    "top": "сверху",
    "right": "справа",
    "bottom": "снизу",
    "left": "слева",
    "Trim top": "Обрезка сверху",
    "Trim right": "Обрезка справа",
    "Trim bottom": "Обрезка снизу",
    "Trim left": "Обрезка слева",
    "Layers / sizes": "Слои / размеры",
    "all": "все",
    "none": "ни одного",

    // ---- move, measure
    "Position": "Положение",
    "⇋ Mirror": "⇋ Зеркально",
    "Reset position": "Сбросить положение",
    "Scale": "Масштаб",
    "Scale in percent": "Масштаб в процентах",
    "Pattern is not at 100%. The check square shows the calibration, not this scale.": "Выкройка не в 100%. Контрольный квадрат показывает калибровку, а не этот масштаб.",
    "Drag on the table or use the arrow keys: 1 mm (1/16″),": "Тяните по столу или жмите стрелки: 1 мм (1/16″),",
    "10 mm (1/2″). Twist with two fingers to turn it; fine turns go around the middle of the mat.": "10 мм (1/2″). Поворот двумя пальцами; точный поворот идёт вокруг середины коврика.",
    "Rotate left (Q)": "Повернуть влево (Q)",
    "Rotate right (E)": "Повернуть вправо (E)",
    "Mirror (F)": "Зеркально (F)",
    "5° left": "5° влево",
    "1° left (Shift+Q)": "1° влево (Shift+Q)",
    "Angle in degrees": "Угол в градусах",
    "1° right (Shift+E)": "1° вправо (Shift+E)",
    "5° right": "5° вправо",
    "📏 Measure": "📏 Измерить",
    "Measure (M)": "Измерить (M)",
    "Drag on the table to draw a line; drag an end to adjust.": "Проведите по столу, чтобы нарисовать линию; конец можно перетащить.",
    "15° steps,": "шаг 15°,",
    "done. Type a length to set the line, or “Is really…” to fix the pattern's scale.": "готово. Введите длину, чтобы задать линию, или «На самом деле…», чтобы поправить масштаб выкройки.",
    "Type a length: the line keeps its direction": "Введите длину: направление линии сохранится",
    "Line {i} length": "Длина линии {i}",
    "Is really…": "На самом деле…",
    "Type the true length of this line to correct the pattern's scale": "Введите настоящую длину этой линии, чтобы поправить масштаб выкройки",
    "True length": "Настоящая длина",
    "Set scale": "Задать масштаб",
    "Delete line": "Удалить линию",
    "Measure works on the whole sheet: tick “Show the whole sheet” in Pieces first": "Измерение работает на целом листе: сначала отметьте «Показать весь лист» в «Деталях»",

    // ---- pieces
    "Mark pieces…": "Отметить детали…",
    "Mark pieces again…": "Отметить детали заново…",
    "These pieces were marked when the pages were joined differently, so they no longer fit. Mark them again.": "Эти детали отмечались, когда листы были склеены иначе, и больше не совпадают. Отметьте их заново.",
    "Piece {i}": "Деталь {i}",
    " · cut": " · вырезана",
    "✓ Cut": "✓ Вырезана",
    "Tick it off once it's cut": "Отметьте, когда вырежете",
    "Show on the table": "Показывать на столе",
    "Grainline…": "Долевая…",
    "Fold line…": "Сгиб…",
    "No fold": "Без сгиба",
    "Grain": "Долевая",
    "Along": "Вдоль",
    "Across": "Поперёк",
    "Bias 45°": "Косая 45°",
    "Tap the grainline printed on the piece: it turns to lie along the table": "Тапните по нарисованной долевой: деталь повернётся вдоль стола",
    "Tap the edge that goes on the fold: the other half appears": "Тапните по краю, который идёт по сгибу: появится вторая половина",
    "Grainline along the table": "Долевая вдоль стола",
    "Grainline across the table": "Долевая поперёк стола",
    "Grainline at 45°, on the bias": "Долевая под 45°, по косой",
    "Show the whole sheet instead": "Показать весь лист",
    "Show all": "Показать все",
    "Show only uncut": "Только невырезанные",
    "Put all back": "Вернуть все на место",
    "Forget pieces": "Забыть детали",
    "Mark each piece once, then move it on its own: tap a piece on the table to pick it, drag it, turn it with two fingers. Drag the empty table to move everything. Move turns and mirrors the picked piece.":
      "Отметьте каждую деталь один раз и двигайте её отдельно: тап по детали на столе выбирает её, дальше тяните, поворачивайте двумя пальцами. Если тянуть пустой стол, едет всё. «Двигать» поворачивает и отражает выбранную деталь.",
    "Grainline": "Долевая",
    ": tap the printed grainline and the piece turns to lie along the table.": ": тапните по нарисованной долевой, и деталь ляжет вдоль стола.",
    "Fold line": "Сгиб",
    ": tap the edge that goes on the fold.": ": тапните по краю, который идёт по сгибу.",
    "Pick a piece on the table first": "Сначала выберите деталь на столе",
    "Tap the grainline printed on the piece, or drag along it": "Тапните по нарисованной долевой или проведите вдоль неё",
    "Tap the edge of the piece that goes on the fold": "Тапните по краю детали, который идёт по сгибу",
    "No straight line there: tap right on the line, or drag along it": "Здесь нет прямой линии: тапните точно по линии или проведите вдоль неё",
    "Fold set: the other half is shown mirrored": "Сгиб задан: вторая половина показана зеркально",

    // ---- hide cut pieces
    "Hide cut pieces": "Скрыть вырезанное",
    "⌫ Remove a line": "⌫ Убрать линию",
    "✂ Hide an area": "✂ Скрыть область",
    "Remove a line": "Убрать линию",
    ": tap a line and the whole line goes. How much counts as one line depends on the PDF.": ": тапните по линии, и она исчезнет целиком. Что считается одной линией, зависит от PDF.",
    "Hide an area": "Скрыть область",
    ": draw around a piece you've cut. Saved with the pattern.": ": обведите вырезанную деталь. Сохраняется вместе с выкройкой.",
    "done.": "готово.",
    "Remove lines (D)": "Убрать линии (D)",
    "Hide an area (X)": "Скрыть область (X)",
    "Hide an area works on the whole sheet: tick “Show the whole sheet” in Pieces first": "«Скрыть область» работает на целом листе: сначала отметьте «Показать весь лист» в «Деталях»",
    "No line there: tap right on a line": "Здесь нет линии: тапните точно по линии",

    // ---- overview, lines, helpers, about
    "Overview": "Обзор",
    "· drag to move · red = mat": "· тяните, чтобы двигать · красное — коврик",
    "Colours": "Цвета",
    "Original colours on black": "Свои цвета на чёрном",
    "One colour on black": "Один цвет на чёрном",
    "Original on white": "Как есть, на белом",
    "Yellow": "Жёлтый",
    "Green": "Зелёный",
    "Cyan": "Голубой",
    "Pink": "Розовый",
    "White": "Белый",
    "Line thickness": "Толщина линий",
    "Thicker": "Толще",
    "original": "как в PDF",
    "Show mat grid": "Показать сетку коврика",
    "Show 10 cm check square": "Показать контрольный квадрат 10 см",
    "Hold a ruler against the check square. It turns red if the screen changed since calibrating.": "Приложите линейку к контрольному квадрату. Он краснеет, если экран изменился после калибровки.",
    "Sewing patterns at 1:1 · works offline · nothing is uploaded": "Выкройки в масштабе 1:1 · работает без интернета · ничего не загружается",
    "Full screen: double-click the projector window, or press its full-screen key.": "Полный экран: двойной клик по окну проектора или его клавиша полного экрана.",
    "hide panel ·": "скрыть панель ·",
    "blank screen ·": "погасить экран ·",
    "rotate (": "поворот (",
    "remove a line ·": "убрать линию ·",
    "hide an area ·": "скрыть область ·",
    "mirror ·": "зеркально ·",
    "measure": "измерить",
    "Free and open source. Saved you an evening of taping?": "Бесплатно и с открытым кодом. Сэкономила вам вечер со скотчем?",
    "☕ Support on Ko-fi": "☕ Поддержать на Ko-fi",
    "Language": "Язык",
    "Count which buttons I use (anonymous, no files or patterns)": "Считать, какими кнопками я пользуюсь (анонимно, без файлов и выкроек)",
    "Pleats Projector: free sewing pattern projector app, PDF patterns at 1:1": "Pleats Projector: бесплатный проектор выкроек, PDF в масштабе 1:1",
  };

  const DICTS = { ru: RU };
  const NAMES = { en: "English", ru: "Русский" };
  const pluralRu = (n) => { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? 0 : a >= 2 && a <= 4 && (b < 10 || b >= 20) ? 1 : 2; };
  const PLURAL = { ru: pluralRu };
  const pick = () => {
    const saved = PP.store && PP.store.get("lang");
    if (saved && (saved === "en" || DICTS[saved])) return saved;
    return /^ru\b/i.test(navigator.language || "") ? "ru" : "en";
  };
  let lang = pick();

  const fill = (s, vars) => (vars ? s.replace(/\{(\w+)\}/g, (m, k) => (k in vars ? vars[k] : m)) : s);
  function t(s, vars, l = lang) {
    let r = DICTS[l] && DICTS[l][s];
    if (Array.isArray(r)) r = r[PLURAL[l]((vars && vars.n) || 0)];
    return fill(typeof r === "string" ? r : s, vars);
  }
  // "{n} piece" / "{n} pieces": English picks by n; other languages look up the plural key
  function tn(n, one, many, vars = {}) {
    const all = { n, ...vars };
    return DICTS[lang] && DICTS[lang][many] ? t(many, all) : fill(n === 1 ? one : many, all);
  }

  // Translate the markup under root, in place: text nodes and a few attributes. Whitespace
  // round a text is kept; inline tags split a sentence into parts, each its own entry.
  const ATTRS = ["title", "aria-label", "placeholder"];
  function apply(root = document, l = lang) {
    const D = DICTS[l];
    if (!D) return 0;
    let n = 0;
    const body = root.body || root;
    const w = (root.ownerDocument || root).createTreeWalker(body, NodeFilter.SHOW_TEXT);
    for (let node; (node = w.nextNode()); ) {
      if (node.parentElement && node.parentElement.closest("script,style,[data-no-i18n]")) continue;
      const v = node.nodeValue, key = v.replace(/\s+/g, " ").trim();
      if (!key || typeof D[key] !== "string") continue;
      const lead = v.match(/^\s*/)[0], tail = v.match(/\s*$/)[0];
      node.nodeValue = lead + D[key] + tail; n++;
    }
    for (const el of body.querySelectorAll("[title],[aria-label],[placeholder]")) {
      if (el.closest("[data-no-i18n]")) continue;
      for (const a of ATTRS) {
        const v = el.getAttribute(a), key = v && v.replace(/\s+/g, " ").trim();
        if (key && typeof D[key] === "string") { el.setAttribute(a, D[key]); n++; }
      }
    }
    const doc = root.ownerDocument || root;
    if (doc.title && typeof D[doc.title] === "string") doc.title = D[doc.title];
    if (doc.documentElement) doc.documentElement.lang = l;
    return n;
  }
  function setLang(l) {
    if (PP.store) PP.store.set("lang", l);
    location.reload();
  }
  apply();
  return { t, tn, apply, setLang, get lang() { return lang; }, NAMES, DICTS };
})();

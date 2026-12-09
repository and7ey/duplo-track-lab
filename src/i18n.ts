export type Lang = 'ru' | 'en';

export const LANGS: Lang[] = ['ru', 'en'];

export function detectLang(): Lang {
  if (typeof navigator === 'undefined') return 'en';
  return navigator.language?.toLowerCase().startsWith('ru') ? 'ru' : 'en';
}

export function isLang(value: unknown): value is Lang {
  return value === 'ru' || value === 'en';
}

type Dict = Record<string, string>;

const ru: Dict = {
  'brand.title': 'Дупло-Путь',
  'brand.sub': 'конструктор железных дорог',
  'brand.subShort': 'конструктор дорог',

  'header.history': 'История',
  'header.parts': 'Мои детали',
  'header.partsShort': 'Детали',
  'header.lang': 'Сменить язык',
  'header.langShort': 'Язык',

  'inv.step1': 'Шаг 1',
  'inv.title': 'Что у тебя есть?',
  'inv.total': '{n} шт.',
  'inv.presets': 'Быстрый выбор наборов',
  'inv.curve': 'Кривые',
  'inv.straight': 'Прямые',
  'inv.switch': 'Стрелки',
  'inv.level': 'Переезды',
  'inv.crossing': 'Пересечения',
  'inv.bridge': 'Мосты',
  'inv.hint.curve': '30° · 12 штук = круг',
  'inv.hint.straight': '128 мм',
  'inv.hint.switch': 'Y-образные, пара',
  'inv.hint.level': 'по длине как прямая',
  'inv.hint.crossing': 'X-образные, 60°',
  'inv.hint.bridge': '2 пандуса + 2 арки',
  'inv.add': 'Добавить',
  'inv.remove': 'Убрать',
  'inv.fractionAria': 'Доля используемых деталей',
  'inv.oddSwitch':
    'Одна стрелка пока останется в запасе: в этой версии стрелки работают парой.',
  'inv.switchInfo': 'Подсказка про стрелки',
  'inv.step2': 'Шаг 2',
  'inv.howMany': 'Сколько деталей взять?',
  'inv.target': '≈ {n} шт.',
  'inv.minTarget': 'мин. 12 шт.',
  'inv.all': 'все',
  'inv.note':
    'Возьмём примерно {target} из {total} деталей. Если ровно не получится — покажем ближайший замкнутый трек.',
  'inv.noteMin':
    'Замкнутый трек начинается с 12 деталей, поэтому соберём минимум, а не {target}.',
  'inv.generalOnly': 'Только произвольная сеть',
  'inv.generalOnlyHint': 'Без шаблонов: поиск по открытым портам. Нужны стрелки.',
  'inv.generate': 'Собрать трек',
  'inv.rebuild': 'Пересобрать трек',
  'inv.another': 'Собрать другой трек',
  'inv.busy': 'Собираю…',
  'inv.local':
    'Детали и история сохраняются в этом браузере. Никаких аккаунтов и отправки данных.',

  'preset.10874': 'Паровозик 10874',
  'preset.10875': 'Грузовой 10875',
  'preset.10882': 'Набор путей 10882',
  'preset.big': 'Паровозик + пути',
  'preset.grand': 'Грузовой + пути',
  'preset.bridge-steam': 'Паровозик + мост',
  'preset.bridge-all': 'Всё вместе + мост',
  'preset.overpass': 'Мост через путь',

  'stage.eyebrow': 'Твой трек',
  'stage.empty': 'Пока пусто',
  'stage.total': 'всего {n}',
  'stage.bothBranches': 'переключай стрелки, чтобы объехать всё',
  'stage.laps': '{n} до полного проезда',
  'stage.numbers': 'Номера',
  'stage.route': 'Маршрут',
  'stage.another': 'Другой трек',
  'stage.emptyTitle': 'Соберём первый трек?',
  'stage.emptyText':
    'Отметь, какие рельсы у тебя есть, и нажми «Собрать трек». Мы предложим замкнутую дорогу, по которой поезд проедет целиком.',
  'stage.emptyButton': 'Собрать трек',
  'stage.busy': 'Подбираю форму трека…',
  'stage.searchVariant': 'вариант {n}',
  'stage.searchNetwork': 'собираю сеть',
  'stage.searchOpen': 'открытых портов: {n}',
  'stage.searchClosed': 'сеть замкнута, проверяю…',
  'stage.searchTemplates': 'проверяю шаблоны…',
  'stage.searchPort': 'подбираю разъезд…',
  'stage.searchRewrite': 'проверяю сеть…',
  'stage.searchElapsed': '{n} с',
  'stage.legend.curve': 'кривая',
  'stage.legend.straight': 'прямая',
  'stage.legend.switch': 'стрелка',
  'stage.legend.level': 'переезд',
  'stage.legend.crossing': 'пересечение',
  'stage.legend.bridge': 'мост',
  'stage.length': '≈ {n} м пути',
  'stage.pieces': 'деталей: {n}',
  'stage.warn.bridge':
    'Мост ставится на прямую секцию из 8 прямых. Добавь прямые из набора 10872.',

  'repeat.simple.title': 'Это тот же овал',
  'repeat.simple.text':
    'Из 12 кривых и 2 прямых получается один и тот же овал — новый вариант отличается только поворотом. Добавь детали или измени долю, чтобы получить другую форму.',
  'repeat.history.title': 'Такой трек уже был',
  'repeat.history.text':
    'Похоже, новых форм для этой доли и набора не осталось. Попробуй добавить детали или изменить долю.',

  'sel.piece': 'Деталь {n} · {type}',
  'sel.connects': 'Соединяется с деталями {list}.',
  'sel.none': 'Соединения не найдены.',
  'sel.switch.left':
    'Сейчас выбрана левая ветка. Нажми на стрелку, чтобы переключить.',
  'sel.switch.right':
    'Сейчас выбрана правая ветка. Нажми на стрелку, чтобы переключить.',
  'sel.bridgeSpan':
    'Между половинами вставлено прямых: {n}. Они считаются в общем количестве.',
  'sel.clear': 'Снять выделение',

  'switch.notice': 'Стрелка {n}: {branch} ветка',
  'switch.left': 'левая',
  'switch.right': 'правая',
  'tip.switches': 'Стрелки',
  'tip.text':
    'У стрелки нет прямого проезда: поезд всегда уходит в левую или правую ветку. Нажми на стрелку прямо на карте — направление меняется сразу, и поезд поедет по выбранной ветке. Кнопка «Поехали» просто запускает поезд.',

  'mini.recent': 'Недавние треки',
  'mini.all': 'Все {n}',
  'mini.empty': 'Сгенерируй первый трек — он появится здесь.',

  'history.eyebrow': 'Твоя коллекция',
  'history.title': 'Собранные треки',
  'history.close': 'Закрыть',
  'history.note':
    'Храним последние 48 треков. Свежие генерации не повторяют то, что уже было за последние дни.',
  'history.empty': 'Здесь появятся треки, которые ты соберёшь.',
  'history.open': 'Открыть',
  'history.delete': 'Удалить',
  'history.current': 'сейчас',
  'history.clear': 'Очистить историю',
  'history.confirm':
    'Удалить все сохранённые треки? Детали останутся в наборе.',

  'how.title': 'Как это работает',
  'how.step1': 'Отметь детали, которые лежат в коробке.',
  'how.step2': 'Выбери, какую долю путей хочется задействовать.',
  'how.step3':
    'Получи замкнутый трек: поезд сможет проехать все ветки, если переключать стрелки.',
  'how.note':
    'Трек можно приблизить двумя пальцами, сдвинуть и вернуть целиком кнопкой «Весь трек».',

  'facts.title': 'Размеры DUPLO',
  'facts.straight': 'Прямая',
  'facts.curve': 'Кривая',
  'facts.circle': 'Круг',
  'facts.switch': 'Стрелка',
  'facts.bridge': 'Мост',
  'facts.straightValue': '128 мм',
  'facts.curveValue': '30° · R 256 мм',
  'facts.circleValue': '12 кривых',
  'facts.switchValue': '2 дуги по 30°',
  'facts.bridgeValue': '1024 мм · 4 детали',
  'facts.source':
    'Геометрия сверена с обмерами duplo-schienen.de, onemetre.net и каталогом Trackplanner.',
  'facts.crossings': 'Пересечение 6376 — две прямые под 60°.',

  'footer.tm':
    'LEGO® и DUPLO® — товарные знаки LEGO Group. Этот сайт — неофициальный проект для маленьких машинистов и не связан с LEGO Group.',
  'footer.current':
    'Сейчас открыт трек «{name}», {n}.',
  'footer.empty': 'Выбери детали и собери первый трек.',

  'canvas.aria':
    'Схема трека «{name}», {n}. Можно приближать двумя пальцами, сдвигать и нажимать на детали.',
  'canvas.zoomIn': 'Приблизить',
  'canvas.zoomOut': 'Отдалить',
  'canvas.fit': 'Весь трек',
  'canvas.go': 'Поехали',
  'canvas.pause': 'Пауза',
  'canvas.mm': 'мм',
  'canvas.m': 'м',

  'unit.piece.one': 'деталь',
  'unit.piece.few': 'детали',
  'unit.piece.many': 'деталей',
  'unit.curve.one': 'кривая',
  'unit.curve.few': 'кривые',
  'unit.curve.many': 'кривых',
  'unit.straight.one': 'прямая',
  'unit.straight.few': 'прямые',
  'unit.straight.many': 'прямых',
  'unit.switch.one': 'стрелка',
  'unit.switch.few': 'стрелки',
  'unit.switch.many': 'стрелок',
  'unit.level.one': 'переезд',
  'unit.level.few': 'переезда',
  'unit.level.many': 'переездов',
  'unit.crossing.one': 'пересечение',
  'unit.crossing.few': 'пересечения',
  'unit.crossing.many': 'пересечений',
  'unit.bridge.one': 'мост',
  'unit.bridge.few': 'моста',
  'unit.bridge.many': 'мостов',
  'unit.lap.one': 'круг',
  'unit.lap.few': 'круга',
  'unit.lap.many': 'кругов',

  'gen.error.curves.title': 'Не хватает кривых для замкнутого круга.',
  'gen.error.curves.advice':
    'Добавь ещё {n} — например, из набора с поездом. Из одних стрелок и прямых замкнуть круг не получится.',
  'gen.error.loop.title': 'Не удалось собрать замкнутый трек из этих деталей.',
  'gen.error.loop.advice':
    'Попробуй добавить несколько прямых или кривых. Для разъезда со стрелками нужно минимум четыре прямых подряд.',
  'gen.error.general.title': 'Поиск не собрал сеть',
  'gen.error.general.advice':
    'Добавь стрелки и кривые или выключи режим «только произвольная сеть».',
  'gen.note.generalOnly':
    'Сеть собрана общим поиском по портам, без шаблонных семейств.',
  'gen.note.graph':
    'Сеть собрана инкрементальной вставкой разъездов в замкнутую базу: много развилок, а не готовый шаблон.',
  'gen.note.wye':
    'Сеть собрана из трёхходовых развязок: деревья, кольца, хорды и разворотные петли, а не готовая форма.',
  'gen.note.random':
    'Сеть выращена свободным перебором портов: новые развязки, хорды и петли, без готовых шаблонов.',
  'gen.note.library':
    'Готовый замкнутый трек из предрасчитанной библиотеки — без поиска в браузере.',
  'gen.note.gallery':
    'Готовая сеть из офлайн-галереи для этого инвентаря — без поиска в браузере.',
  'gen.note.v2':
    'Сеть собрана точным движком v2: стыки в ℚ(√2,√3), затем проверка коллизий и маршрута поезда.',
  'gen.note.chord':
    'Сетевая хорда: петля и две стрелки, свободные ветки соединены отдельным путём. Проезд проверен с переключением стрелок.',
  'gen.note.crossing':
    'Сеть с X-пересечением; замыкание с измеренным натягом {mm} мм, затем проверка маршрута поезда.',
  'gen.note.bridge3d':
    'Точная 3D-сеть: пандусы и арки в ℚ(√2,√3), вершина моста 76.8 мм, все стыки и маршрут проверены.',
  'gen.note.reverse':
    'Сеть собрана обратным решателем: обязательства по развязкам разобраны до полного замыкания, затем план уложен точными деталями.',
  'gen.error.generic.title': 'Не получилось собрать трек.',
  'gen.error.generic.advice':
    'Попробуй изменить количество деталей или нажать «Собрать другой трек».',
  'gen.note.min': 'Замкнутый трек начинается с 12 деталей — используем {n}.',
  'gen.note.closest':
    'Получилось {n} из {target} — ближайший замкнутый трек из этого набора.',
  'gen.note.left':
    'Останется в коробке: {items} — трек замкнут, лишние детали не нужны.',
  'gen.note.variety':
    'Это одна из интересных форм для твоего набора: {n} из {target}.',
  'gen.note.remaining': 'Не поместятся в эту форму: {items}.',
  'gen.note.gap':
    'Ветки проходят близко — проверь зазор на полу.',
  'gen.note.over':
    'Получилось {n} из {target} — форме нужно чуть больше деталей, чтобы задействовать стрелки и мосты.',
  'gen.note.limit':
    'Это близко к максимуму поддерживаемых форм: остальные детали не помещаются в одну замкнутую дорогу.',
  'gen.rec.switchLimit':
    'С {curves} кривыми в одной замкнутой дороге помещается максимум {max}; ещё {extra} останутся в запасе.',
  'gen.rec.switchNoRoom':
    'Для стрелок в этой форме не хватает кривых: нужен разъезд на 16 кривых или двойная петля на 20 кривых.',
  'gen.note.overpassNoSwitches':
    'Путепровод использует 18 кривых, поэтому на разъезды кривых уже не остаётся.',
  'gen.note.splitBridge':
    'Мост разделён на две половины, между ними {straights} на опорах.',
  'gen.note.theta':
    'Общий прямой участок делят два круга: стрелки выбирают, в какой круг ехать.',
  'gen.note.thetaBridge': 'Общий участок поднят на мост.',
  'gen.note.matching':
    'Сеть собрана общим поиском по открытым портам, а не из фиксированного шаблона.',
  'gen.note.flex':
    'Форма собирается с небольшим натягом ~{mm} мм на стыках — это нормально для пересечения 6376.',
  'gen.rec.curves': 'Для круга нужно ещё {n}.',
  'gen.rec.bridge':
    'Для моста нужно минимум 8 прямых подряд — добавь прямые из набора 10872.',
  'gen.rec.switches':
    'Стрелки пока некуда ставить: для разъезда нужно 4 прямые подряд.',

  'names.doubleLoop': 'Двойная петля',
  'names.theta': 'Два круга на общем пути',
  'names.switchWeb': 'Стрелочная сеть',
  'names.passingLoop': 'Разъезд',
  'names.doublePassingLoop': 'Двойной разъезд',
  'names.circle': 'Кружок',
  'names.stadium': 'Стадион',
  'names.longLoop': 'Длинная петля',
  'names.field': 'Полянка',
  'names.oval': 'Овал',
  'names.bridge': 'Мост',
  'names.bridgeLoop': 'Мостовая петля',
  'names.bridgePassingLoop': 'Мост и разъезд',
  'names.overpass': 'Мост через путь',
  'names.splitOverpass': 'Раздвинутый мост',
  'names.figureEight': 'Восьмёрка',
  'names.dodecagon': 'Двенадцатигранник',
  'names.hexLoop': 'Шестиугольник',
  'names.squareLoop': 'Скруглённый квадрат',
  'names.triangleLoop': 'Треугольник',
  'names.crossingLoop': 'Петля с пересечением',
  'names.chord': 'Хорда',
  'names.clover': 'Тройная петля',
  'names.doubleCrossover': 'Двойной перекрёсток',

  'date.today': 'сегодня, {time}',
  'date.yesterday': 'вчера, {time}',
};

const en: Dict = {
  'brand.title': 'Duplo Track Lab',
  'brand.sub': 'DUPLO track builder',
  'brand.subShort': 'track builder',

  'header.history': 'History',
  'header.parts': 'My parts',
  'header.partsShort': 'Parts',
  'header.lang': 'Switch language',
  'header.langShort': 'Language',

  'inv.step1': 'Step 1',
  'inv.title': 'What do you have?',
  'inv.total': '{n} pcs',
  'inv.presets': 'Quick set presets',
  'inv.curve': 'Curves',
  'inv.straight': 'Straights',
  'inv.switch': 'Switches',
  'inv.level': 'Level crossings',
  'inv.crossing': 'Crossings',
  'inv.bridge': 'Bridges',
  'inv.hint.curve': '30° · 12 make a circle',
  'inv.hint.straight': '128 mm',
  'inv.hint.switch': 'Y-shaped, pair',
  'inv.hint.level': 'same length as a straight',
  'inv.hint.crossing': 'X-shaped, 60°',
  'inv.hint.bridge': '2 ramps + 2 arches',
  'inv.add': 'Add',
  'inv.remove': 'Remove',
  'inv.fractionAria': 'Share of pieces to use',
  'inv.oddSwitch':
    'One switch will stay unused: in this version switches work in pairs.',
  'inv.step2': 'Step 2',
  'inv.howMany': 'How many pieces?',
  'inv.target': '≈ {n} pcs',
  'inv.minTarget': 'min. 12 pcs',
  'inv.all': 'all',
  'inv.note':
    'About {target} of {total} pieces. If it does not fit exactly, we will show the closest closed track.',
  'inv.noteMin':
    'A closed track starts at 12 pieces, so we will build the minimum instead of {target}.',
  'inv.generalOnly': 'Search-built network only',
  'inv.generalOnlyHint': 'No templates: open-port search. Needs switches.',
  'inv.generate': 'Build track',
  'inv.rebuild': 'Rebuild track',
  'inv.another': 'Build another track',
  'inv.busy': 'Building…',
  'inv.local':
    'Pieces and history are stored in this browser. No accounts, no data sent.',

  'preset.10874': 'Steam Train 10874',
  'preset.10875': 'Cargo Train 10875',
  'preset.10882': 'Track Pack 10882',
  'preset.big': 'Steam + tracks',
  'preset.grand': 'Cargo + tracks',
  'preset.bridge-steam': 'Steam + bridge',
  'preset.bridge-all': 'Everything + bridge',
  'preset.overpass': 'Bridge overpass',

  'stage.eyebrow': 'Your track',
  'stage.empty': 'Nothing yet',
  'stage.total': '{n} total',
  'stage.bothBranches': 'flip switches to explore the loop',
  'stage.laps': '{n} to cover everything',
  'stage.numbers': 'Numbers',
  'stage.route': 'Route',
  'stage.another': 'Another track',
  'stage.emptyTitle': 'Let’s build the first track?',
  'stage.emptyText':
    'Mark the rails you have and press “Build track”. We will suggest a closed loop the train can drive all the way around.',
  'stage.emptyButton': 'Build track',
  'stage.busy': 'Finding a track shape…',
  'stage.searchVariant': 'variant {n}',
  'stage.searchNetwork': 'connecting ports',
  'stage.searchOpen': 'open ports: {n}',
  'stage.searchClosed': 'network closed, checking…',
  'stage.searchTemplates': 'checking templates…',
  'stage.searchPort': 'checking passing loops…',
  'stage.searchRewrite': 'checking the network…',
  'stage.searchElapsed': '{n}s',
  'stage.legend.curve': 'curve',
  'stage.legend.straight': 'straight',
  'stage.legend.switch': 'switch',
  'stage.legend.level': 'level crossing',
  'stage.legend.crossing': 'crossing',
  'stage.legend.bridge': 'bridge',
  'stage.length': '≈ {n} m of track',
  'stage.pieces': 'pieces: {n}',
  'stage.warn.bridge':
    'A bridge needs a straight section of 8 straights. Add the straights from set 10872.',

  'repeat.simple.title': 'It’s the same oval',
  'repeat.simple.text':
    'Twelve curves and two straights always make the same oval — a new version only differs by rotation. Add more pieces or change the share to get another shape.',
  'repeat.history.title': 'You have built this one before',
  'repeat.history.text':
    'It looks like there are no new shapes left for this share and parts set. Try adding pieces or changing the share.',

  'sel.piece': 'Piece {n} · {type}',
  'sel.connects': 'Connects to pieces {list}.',
  'sel.none': 'No connections found.',
  'sel.switch.left':
    'The left branch is selected. Tap the switch to change it.',
  'sel.switch.right':
    'The right branch is selected. Tap the switch to change it.',
  'sel.bridgeSpan':
    'Straights between the halves: {n}. They are included in the piece count.',
  'sel.clear': 'Clear selection',

  'switch.notice': 'Switch {n}: {branch} branch',
  'switch.left': 'left',
  'switch.right': 'right',
  'tip.switches': 'Switches',
  'tip.text':
    'A switch has no straight route: the train always takes the left or right branch. Tap the switch on the map — the direction changes immediately and the train takes that branch. “Go” just starts the train.',

  'mini.recent': 'Recent tracks',
  'mini.all': 'All {n}',
  'mini.empty': 'Build your first track — it will appear here.',

  'history.eyebrow': 'Your collection',
  'history.title': 'Saved tracks',
  'history.close': 'Close',
  'history.note':
    'We keep the last 48 tracks. Fresh builds avoid what you already had in the last days.',
  'history.empty': 'Tracks you build will appear here.',
  'history.open': 'Open',
  'history.delete': 'Delete',
  'history.current': 'current',
  'history.clear': 'Clear history',
  'history.confirm':
    'Delete all saved tracks? Your parts inventory will stay.',

  'how.title': 'How it works',
  'how.step1': 'Mark the pieces you have in the box.',
  'how.step2': 'Choose how much of the track collection to use.',
  'how.step3':
    'Get a closed track: the train can cover every branch if you flip the switches.',
  'how.note':
    'Pinch to zoom, drag to pan, and use “Fit” to see the whole track.',

  'facts.title': 'DUPLO dimensions',
  'facts.straight': 'Straight',
  'facts.curve': 'Curve',
  'facts.circle': 'Circle',
  'facts.switch': 'Switch',
  'facts.bridge': 'Bridge',
  'facts.straightValue': '128 mm',
  'facts.curveValue': '30° · R 256 mm',
  'facts.circleValue': '12 curves',
  'facts.switchValue': 'two 30° arms',
  'facts.bridgeValue': '1024 mm · 4 pieces',
  'facts.source':
    'Geometry checked against duplo-schienen.de, onemetre.net and the Trackplanner catalogue.',
  'facts.crossings': 'Crossing 6376 — two straights at 60°.',

  'footer.tm':
    'LEGO® and DUPLO® are trademarks of the LEGO Group. This is an unofficial project for little drivers and is not affiliated with the LEGO Group.',
  'footer.current': 'Showing “{name}”, {n}.',
  'footer.empty': 'Choose your parts and build the first track.',

  'canvas.aria':
    'Track diagram “{name}”, {n}. Pinch to zoom, drag to pan and tap a piece.',
  'canvas.zoomIn': 'Zoom in',
  'canvas.zoomOut': 'Zoom out',
  'canvas.fit': 'Fit',
  'canvas.go': 'Go',
  'canvas.pause': 'Pause',
  'canvas.mm': 'mm',
  'canvas.m': 'm',

  'unit.piece.one': 'piece',
  'unit.piece.few': 'pieces',
  'unit.piece.many': 'pieces',
  'unit.curve.one': 'curve',
  'unit.curve.few': 'curves',
  'unit.curve.many': 'curves',
  'unit.straight.one': 'straight',
  'unit.straight.few': 'straights',
  'unit.straight.many': 'straights',
  'unit.switch.one': 'switch',
  'unit.switch.few': 'switches',
  'unit.switch.many': 'switches',
  'unit.level.one': 'level crossing',
  'unit.level.few': 'level crossings',
  'unit.level.many': 'level crossings',
  'unit.crossing.one': 'crossing',
  'unit.crossing.few': 'crossings',
  'unit.crossing.many': 'crossings',
  'unit.bridge.one': 'bridge',
  'unit.bridge.few': 'bridges',
  'unit.bridge.many': 'bridges',
  'unit.lap.one': 'lap',
  'unit.lap.few': 'laps',
  'unit.lap.many': 'laps',

  'gen.error.curves.title': 'Not enough curves for a closed loop.',
  'gen.error.curves.advice':
    'Add {n} more — for example from a train set. Switches and straights alone cannot close a circle.',
  'gen.error.loop.title': 'Could not build a closed track from these pieces.',
  'gen.error.loop.advice':
    'Try adding a few straights or curves. A switch passing loop needs at least four straights in a row.',
  'gen.error.general.title': 'The search could not close a network',
  'gen.error.general.advice':
    'Add switches and curves, or turn off “search-built network only”.',
  'gen.note.generalOnly':
    'This network was built by the open-port search, with no template families.',
  'gen.note.graph':
    'This network was built by incrementally inserting passing loops into a closed base, not from a ready template.',
  'gen.note.wye':
    'This network is built from three-way switch junctions: trees, rings, chords and turning loops, not a fixed shape.',
  'gen.note.random':
    'The network was grown by free port exploration: new junctions, chords and loops, no fixed templates.',
  'gen.note.library':
    'A ready closed track from the precomputed library — no search in the browser.',
  'gen.note.gallery':
    'A ready network from the offline gallery for this inventory — no search in the browser.',
  'gen.note.v2':
    'Built by the exact v2 engine: joints in ℚ(√2,√3), then collision and train-route checks.',
  'gen.note.chord':
    'Network chord: a loop plus two switches, their free branches joined by a separate path. Train coverage checked across switch states.',
  'gen.note.crossing':
    'Network with an X-crossing; closure uses a measured {mm} mm forced fit, then train-route checks.',
  'gen.note.bridge3d':
    'Exact 3D network: ramps and arches in ℚ(√2,√3), bridge crest 76.8 mm, all joints and the train route verified.',
  'gen.note.reverse':
    'Built by the reverse solver: junction obligations were decomposed to a full closure, then the plan was laid out with exact pieces.',
  'gen.error.generic.title': 'Could not build the track.',
  'gen.error.generic.advice':
    'Try changing the number of pieces or press “Build another track”.',
  'gen.note.min': 'A closed track starts at 12 pieces — using {n}.',
  'gen.note.closest':
    'Built {n} of {target} pieces — the closest closed track from this set.',
  'gen.note.left':
    'Left in the box: {items} — the track is closed and does not need them.',
  'gen.note.variety':
    'One of the interesting shapes for your set: {n} of {target} pieces.',
  'gen.note.remaining': 'Do not fit into this shape: {items}.',
  'gen.note.gap': 'The branches pass close — check the gap on the floor.',
  'gen.note.over':
    'Built {n} of {target} — this shape needs a few extra pieces to use the switches and bridges.',
  'gen.note.limit':
    'This is close to the maximum for the supported shapes: the rest of the pieces do not fit into one closed loop.',
  'gen.rec.switchLimit':
    'With {curves} curves, one closed loop can hold at most {max}; another {extra} will stay unused.',
  'gen.rec.switchNoRoom':
    'There are not enough curves for switches in this shape: a passing loop needs 16 curves, a double loop needs 20.',
  'gen.note.overpassNoSwitches':
    'The overpass uses 18 curves, so there are no curves left for switch passing loops.',
  'gen.note.splitBridge':
    'The bridge is split into two halves with {straights} on supports between them.',
  'gen.note.theta':
    'Two loops share the same straight run: the switches choose which loop to take.',
  'gen.note.thetaBridge': 'The shared run is raised onto a bridge.',
  'gen.note.matching':
    'This network was assembled by the open-port search, not from a fixed template.',
  'gen.note.flex':
    'This shape is assembled with a small ~{mm} mm stretch at the joints — normal for crossing 6376.',
  'gen.rec.curves': 'A closed loop needs {n} more.',
  'gen.rec.bridge':
    'A bridge needs at least 8 straights in a row — add the straights from set 10872.',
  'gen.rec.switches':
    'Switches have nowhere to go yet: a passing loop needs 4 straights in a row.',

  'names.doubleLoop': 'Double loop',
  'names.theta': 'Twin loops on a shared run',
  'names.switchWeb': 'Switch web',
  'names.passingLoop': 'Passing loop',
  'names.doublePassingLoop': 'Double passing loop',
  'names.circle': 'Circle',
  'names.stadium': 'Stadium',
  'names.longLoop': 'Long loop',
  'names.field': 'Meadow',
  'names.oval': 'Oval',
  'names.bridge': 'Bridge',
  'names.bridgeLoop': 'Bridge loop',
  'names.bridgePassingLoop': 'Bridge & passing loop',
  'names.overpass': 'Bridge overpass',
  'names.splitOverpass': 'Split bridge overpass',
  'names.figureEight': 'Figure eight',
  'names.dodecagon': 'Dodecagon',
  'names.hexLoop': 'Hexagon',
  'names.squareLoop': 'Rounded square',
  'names.triangleLoop': 'Triangle',
  'names.crossingLoop': 'Crossing loop',
  'names.chord': 'Chord',
  'names.clover': 'Triple loop',
  'names.doubleCrossover': 'Double crossover',

  'date.today': 'today, {time}',
  'date.yesterday': 'yesterday, {time}',
};

const DICTS: Record<Lang, Dict> = { ru, en };

export function t(
  lang: Lang,
  key: string,
  params?: Record<string, string | number>,
): string {
  const dict = DICTS[lang];
  let value = dict[key] ?? DICTS.en[key] ?? key;
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      value = value.replaceAll(`{${k}}`, String(v));
    }
  }
  return value;
}

export type UnitKind =
  | 'piece'
  | 'curve'
  | 'straight'
  | 'switch'
  | 'level'
  | 'crossing'
  | 'bridge'
  | 'lap';

const RU_PLURAL = new Intl.PluralRules('ru-RU');

function ruUnitForm(n: number): 'one' | 'few' | 'many' {
  const rule = RU_PLURAL.select(n);
  if (rule === 'one') return 'one';
  if (rule === 'few') return 'few';
  return 'many';
}

/** «12 кривых», «1 мост», «1 piece», «2 curves». */
export function countUnit(lang: Lang, n: number, unit: UnitKind): string {
  const form = lang === 'ru' ? ruUnitForm(n) : n === 1 ? 'one' : 'many';
  return `${n} ${t(lang, `unit.${unit}.${form}`)}`;
}

export function unitWord(lang: Lang, n: number, unit: UnitKind): string {
  const form = lang === 'ru' ? ruUnitForm(n) : n === 1 ? 'one' : 'many';
  return t(lang, `unit.${unit}.${form}`);
}

export interface CountSet {
  straight: number;
  curve: number;
  switch: number;
  level: number;
  crossing?: number;
  bridge?: number;
}

export function describeCounts(lang: Lang, counts: CountSet): string {
  const bits: string[] = [];
  if (counts.curve) bits.push(countUnit(lang, counts.curve, 'curve'));
  if (counts.straight) bits.push(countUnit(lang, counts.straight, 'straight'));
  if (counts.switch) bits.push(countUnit(lang, counts.switch, 'switch'));
  if (counts.level) bits.push(countUnit(lang, counts.level, 'level'));
  if (counts.crossing) {
    bits.push(countUnit(lang, counts.crossing, 'crossing'));
  }
  if (counts.bridge) {
    bits.push(
      `${countUnit(lang, counts.bridge, 'bridge')} (${countUnit(
        lang,
        counts.bridge * 4,
        'piece',
      )})`,
    );
  }
  return bits.join(' · ');
}

export function layoutName(lang: Lang, key: string | undefined, fallback: string): string {
  return key ? t(lang, `names.${key}`) : fallback;
}

export function formatDate(ts: number, lang: Lang): string {
  const d = new Date(ts);
  const now = new Date();
  const time = d.toLocaleTimeString(lang === 'ru' ? 'ru-RU' : 'en-GB', {
    hour: '2-digit',
    minute: '2-digit',
  });
  if (
    d.getDate() === now.getDate() &&
    d.getMonth() === now.getMonth() &&
    d.getFullYear() === now.getFullYear()
  ) {
    return t(lang, 'date.today', { time });
  }
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (
    d.getDate() === yesterday.getDate() &&
    d.getMonth() === yesterday.getMonth() &&
    d.getFullYear() === yesterday.getFullYear()
  ) {
    return t(lang, 'date.yesterday', { time });
  }
  return d.toLocaleDateString(lang === 'ru' ? 'ru-RU' : 'en-GB', {
    day: 'numeric',
    month: 'short',
  });
}

export function setDocumentLanguage(lang: Lang): void {
  if (typeof document === 'undefined') return;
  document.documentElement.lang = lang;
  document.title =
    lang === 'ru'
      ? 'Дупло-Путь — конструктор железных дорог LEGO DUPLO'
      : 'Duplo Track Lab — LEGO DUPLO track builder';
  const description = document.querySelector('meta[name="description"]');
  description?.setAttribute(
    'content',
    lang === 'ru'
      ? 'Дупло-Путь — генератор замкнутых железных дорог из деталей LEGO DUPLO. Укажи свои рельсы и получи трек, который поезд проедет целиком.'
      : 'Duplo Track Lab — build closed LEGO DUPLO train tracks from the pieces you own. Pick your rails and get a loop the train can drive all the way around.',
  );
}

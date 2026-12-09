# Сравнение с duplotrain

Данные duplotrain — из его `docs/performance.md` и README (Python, AGPL-3.0).
Наши — локальные замеры v2/DFS на этой машине.

| Параметр | duplotrain | duplo-track-lab v2 |
| --- | --- | --- |
| Арифметика | ℚ(√2,√3), `Fraction` | ℚ(√2,√3), BigInt `Fraction` |
| Замыкание | точное равенство | точное равенство |
| Каталог | JSON + ramp/span/buffer | JSON-подобный TS-каталог, ramp/span/buffer |
| 3D | ramp/span/floor/clearance | точный bridge edge, validator; 3D-мост выведен в UI |
| Поиск | DFS + reverse tables + symmetry | DFS + MCV + dedupe + resource reverse tables + full reverse obligations + reverse synthesis with plan |
| Пересечения | X как два пути | 500+ замкнутых X-сетей с измеренным люфтом 9.19 мм; в обычной генерации X и мосты включаются автоматически в случайные моменты |
| Симулятор | `drive.py`, классификация | `simulateExact` + `checkLayout` |
| 65 тестов | да | 122 теста (28 файлов) |
| 30 completion-кейсов, lookahead 10 | 0.394 с (наш замер) | — |
| 30 completion-кейсов, lookahead 0 | 3.721 с (наш замер) | — |
| Все петли 12 кривых + 6 прямых | 0.13 с | — |
| 100 reversing loops | 0.25 с | — |
| 10 v2-сетей | — | 0.42 с |
| 100 v2-сетей | — | 2.9 с |
| 1000 v2-сетей + симулятор | — | 29 с, 0 ошибок |
| 1000 3D-мостов + симулятор | — | 0.785 с, 0 ошибок |
| 12/24/48 стрелок | — | 75/86/121 мс |

Прямой замер duplotrain на этой машине (`benchmarks/completion.py --repeats 3`,
Python 3.15): 30 completion-кейсов за 0.394 с с reverse-таблицами
(`lookahead 10`) и за 3.721 с без них (`lookahead 0`). Это подтверждает,
что основной выигрыш duplotrain дают именно reverse tables, а не сама
арифметика.

Вывод: по exact-арифметике и базовой генерации мы близки; ресурсная
reverse-reachability с инвентарём работает как точное отсечение и в фазе
роста, и в эндшпиле, но симметрийного сокращения у duplotrain всё ещё больше.
Crossing-сети генерируются сотнями, но с измеренным люфтом: точного
нулевого замыкания у 6376 в 30°-решётке нет. 3D-мост, симулятор и запуск в UI у нас закрыты.

Точный 3D-мост теперь выведен в UI: `ramp + span + span + ramp`
схлопывается в макропредмет «мост» с сохранением всех точных стыков
(`solveV2BridgeLayout`, `tests/ui.bridge.test.tsx`).

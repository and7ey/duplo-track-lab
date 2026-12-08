# Сравнение с duplotrain

Данные duplotrain — из его `docs/performance.md` и README (Python, AGPL-3.0).
Наши — локальные замеры v2/DFS на этой машине.

| Параметр | duplotrain | duplo-track-lab v2 |
| --- | --- | --- |
| Арифметика | ℚ(√2,√3), `Fraction` | ℚ(√2,√3), BigInt `Fraction` |
| Замыкание | точное равенство | точное равенство |
| Каталог | JSON + ramp/span/buffer | JSON-подобный TS-каталог, ramp/span/buffer |
| 3D | ramp/span/floor/clearance | точный bridge edge, validator; UI пока z=0 |
| Поиск | DFS + reverse tables + symmetry | DFS + MCV + state dedupe + bounded reach ordering |
| Пересечения | X как два пути | X-узел в DFS; замкнутая crossing-сеть не найдена |
| Симулятор | `drive.py`, классификация | `simulateExact` + `checkLayout` |
| 65 тестов | да | 98 тестов |
| 30 completion-кейсов | 0.78 с | — |
| Все петли 12 кривых + 6 прямых | 0.13 с | — |
| 100 reversing loops | 0.25 с | — |
| 10 v2-сетей | — | 0.42 с |
| 100 v2-сетей | — | 2.9 с |
| 1000 v2-сетей + симулятор | — | 29 с, 0 ошибок |
| 12/24/48 стрелок | — | 75/86/121 мс |

Вывод: по exact-арифметике и базовой генерации мы близки; по reverse
reachability, симметрийному сокращению, 3D-сетям в UI и проверке
crossing-сетей duplotrain всё ещё существенно впереди.

Точный 3D-мост теперь выведен в UI: `ramp + span + span + ramp`
схлопывается в макропредмет «мост» с сохранением всех точных стыков
(`solveV2BridgeLayout`, `tests/ui.bridge.test.tsx`).

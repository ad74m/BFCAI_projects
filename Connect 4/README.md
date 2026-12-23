<div align="center">

<img src="assets/hero.svg" width="100%" alt="Connect Four AI: Minimax with alpha-beta pruning">

![Python](https://img.shields.io/badge/Python-3-3776AB?logo=python&logoColor=white)
![Dependencies](https://img.shields.io/badge/dependencies-none-4cc38a)
![Tests](https://img.shields.io/badge/tests-11%20passing-4cc38a)
![Interfaces](https://img.shields.io/badge/interfaces-CLI%20%2B%20GUI-f0b429)

A playable Connect Four game with an AI opponent, built for an **Artificial Intelligence** course project (2026/2027).

<table><tr>
<td align="center" width="96"><a href="#start"><img src="assets/icon_start.svg" width="38" alt=""><br><b>Start</b></a></td>
<td align="center" width="96"><a href="#screens"><img src="assets/icon_screens.svg" width="38" alt=""><br><b>Screens</b></a></td>
<td align="center" width="96"><a href="#rules"><img src="assets/icon_rules.svg" width="38" alt=""><br><b>Game</b></a></td>
<td align="center" width="96"><a href="#ai"><img src="assets/icon_ai.svg" width="38" alt=""><br><b>AI</b></a></td>
<td align="center" width="96"><a href="#levels"><img src="assets/icon_levels.svg" width="38" alt=""><br><b>Levels</b></a></td>
<td align="center" width="96"><a href="#speed"><img src="assets/icon_speed.svg" width="38" alt=""><br><b>Speed</b></a></td>
<td align="center" width="96"><a href="#code"><img src="assets/icon_code.svg" width="38" alt=""><br><b>Code</b></a></td>
<td align="center" width="96"><a href="#tests"><img src="assets/icon_tests.svg" width="38" alt=""><br><b>Tests</b></a></td>
</tr></table>

</div>

<img src="assets/divider.svg" width="100%" alt="">

<a id="start"></a>

## <img src="assets/icon_start.svg" width="30" alt="">&nbsp; Quick start

```bash
cd connect4_minimax

python main.py                      # text game
python main.py --gui                # window game (same as: python run_gui.py)
python main.py --rows 7 --cols 8    # bigger board
```

No packages to install. The window version uses `tkinter`, which some Linux systems ship separately (`sudo apt install python3-tk`).

**Three modes:** Human vs AI · AI vs AI · Human vs Human

### How to play

- **Text game:** choose the mode, the AI level and your side, then type a column number on each turn.
- **Window game:** choose the mode, your side and the AI level, press **New game**, then click a column.

<img src="assets/divider.svg" width="100%" alt="">

<a id="screens"></a>

## <img src="assets/icon_screens.svg" width="30" alt="">&nbsp; Screens

<div align="center">
<img src="assets/gui.png" width="80%" alt="The tkinter window during a game">
</div>

<details>
<summary><b>Text interface</b></summary>

```text
AI (hard) plays column 4  [1319 nodes, 0.02s]

  1   2   3   4   5   6   7
|   |   |   |   |   |   |   |
|   |   |   |   |   |   |   |
|   |   |   |   |   |   |   |
|   |   |   |   |   |   |   |
|   |   |   |   |   |   |   |
|   |   |   | X |   |   |   |
+---+---+---+---+---+---+---+
```

Invalid input is rejected with a clear message: not a number, outside the board, or a full column.
</details>

<img src="assets/divider.svg" width="100%" alt="">

<a id="rules"></a>

## <img src="assets/icon_rules.svg" width="30" alt="">&nbsp; The game

### Project idea

A good computer opponent has to look ahead, imagine the other player's replies, and choose the move with the best guaranteed result. That makes Connect Four a good AI exercise.

**Goal:** a Connect Four game with a Minimax AI using alpha-beta pruning, three difficulty levels, and a clean, testable design.

| # | Objective | What it means |
|:-:|---|---|
| 1 | **Model the game** | State, moves, winner and score |
| 2 | **Minimax search** | Look ahead and pick the best move |
| 3 | **Prune branches** | Skip branches that cannot matter |
| 4 | **Score positions** | Estimate who is winning |
| 5 | **Three levels** | Easy, Medium and Hard AI |
| 6 | **Play and test** | Text and window game, 11 unit tests |

### Rules

Players take turns dropping pieces into a board of 7 columns and 6 rows. A piece falls to the lowest empty cell. Four in a row wins (across, up or diagonal). A full board with no winner is a draw.

### Formal definition

| Element | In this project |
|---|---|
| **State** | Board (tuple of rows), player to move, winner, pieces played |
| **Initial state** | Empty 6 × 7 board, **X** (red) moves first |
| **Actions** | Any column whose top cell is empty |
| **Result** | The piece falls to the lowest empty cell; a new state is returned |
| **Terminal test** | Four in a row, or a full board |
| **Utility** | `+1` X wins · `-1` O wins · `0` draw |

<img src="assets/divider.svg" width="100%" alt="">

<a id="ai"></a>

## <img src="assets/icon_ai.svg" width="30" alt="">&nbsp; How the AI thinks

```mermaid
flowchart LR
    A([Current board]) --> B[Try each legal move<br/>centre columns first]
    B --> C{Game over or<br/>depth limit?}
    C -- No --> D[Opponent replies<br/>MAX / MIN alternate] --> C
    C -- Game over --> E[Win / loss: ±10,000 + depth<br/>Draw: 0]
    C -- Depth limit --> F[Heuristic score]
    E --> G([Back up values and play the best move])
    F --> G
```

| Term | Meaning |
|---|---|
| **Depth** | How many moves ahead the AI looks |
| **MAX and MIN** | X maximizes the score, O minimizes it |
| **Heuristic** | A guess of who is winning when the search stops |
| **Pruning** | Skipping branches that cannot change the final choice |

### Minimax in 4 steps

1. **Generate:** list every column that is not full.
2. **Look ahead:** try each move and each reply, down to the depth limit.
3. **Score:** give each final position a number.
4. **Back up:** MAX keeps the highest value, MIN the lowest. Play the best move.

### A small example

```mermaid
flowchart TD
    R([MAX picks 3]) --> L[Left<br/>MIN picks 3]
    R --> M[Middle<br/>MIN picks 2]
    R --> N[Right<br/>MIN picks 2]
    L --> L1[3] & L2[12] & L3[8]
    M --> M1[2] & M2[4] & M3[6]
    N --> N1[14] & N2[5] & N3[2]
```

MIN takes the lowest score in each group, then MAX takes the highest of those, so MAX plays **left**.

**Alpha-beta pruning** stops exploring a branch as soon as it can no longer change the decision. Here, MAX already has 3 from the left move. The first score in the middle group is 2, so MIN can force 2 or less there. The scores 4 and 6 are never checked, and the answer stays the same.

Adding the remaining depth to a win makes the AI prefer **faster wins and slower losses**.

### Heuristic

Every window of 4 cells that only one player can still complete is scored (positive for X, negative for O). A 6 × 7 board has 69 windows.

| Pieces in an open window | 1 | 2 | 3 |
|---|:-:|:-:|:-:|
| Score | ±1 | ±5 | ±25 |

Each piece in the centre column adds another ±3. A window holding both colours scores 0.

<img src="assets/divider.svg" width="100%" alt="">

<a id="levels"></a>

## <img src="assets/icon_levels.svg" width="30" alt="">&nbsp; Difficulty levels

| Level | Looks ahead | Random moves | Positions* | Time* |
|---|:-:|:-:|--:|--:|
| 🟢 **Easy** | 2 moves | 30% | 20 | < 1 ms |
| 🟡 **Medium** | 4 moves | none | 172 | ≈ 3 ms |
| 🔴 **Hard** | 6 moves | none | 1,319 | ≈ 20 ms |

<sub>* First move on a 6 × 7 board, when a search is run. Times depend on the machine.</sub>

<img src="assets/divider.svg" width="100%" alt="">

<a id="speed"></a>

## <img src="assets/icon_speed.svg" width="30" alt="">&nbsp; Performance

<img src="assets/pruning.svg" width="100%" alt="Alpha-beta searches 1,319 positions at depth 6 instead of 137,256">

| Depth | Plain minimax | With alpha-beta | Difference |
|:-:|--:|--:|--:|
| 4 | 2,800 | 172 | 16× fewer |
| 5 | 19,607 | 674 | 29× fewer |
| 6 | 137,256 | 1,319 | 104× fewer |

<sub>Positions searched for the first move on a 6 × 7 board. Both methods choose the same move value.</sub>

<img src="assets/divider.svg" width="100%" alt="">

<a id="code"></a>

## <img src="assets/icon_code.svg" width="30" alt="">&nbsp; Architecture

```mermaid
flowchart TD
    main[main.py / run_gui.py] --> cli[cli.py] & gui[gui.py]
    cli --> runner[game_runner.py]
    cli & gui --> players[players.py]
    players --> ai[minimax.py]
    ai --> iface[[game_interface.py]]
    rules[connect_four.py] -. implements .-> iface
```

| File | Responsibility |
|---|---|
| `game_interface.py` | The contract the AI works through |
| `connect_four.py` | Rules, winner detection, heuristic |
| `minimax.py` | Minimax with alpha-beta pruning |
| `players.py` | Human and AI players, difficulty levels |
| `game_runner.py` | Game loop for the text interface |
| `cli.py` / `gui.py` | Text and window interfaces |
| `main.py` / `run_gui.py` | Entry points |
| `tests/test_game.py` | Unit tests |

10 files, 565 lines of Python, no external libraries.

The search never reads the board directly, so another two-player, turn-based, deterministic game can be plugged in by implementing `Game`:

`initial_state` · `player` · `actions` · `result` · `is_terminal` · `utility` · `evaluate`

<img src="assets/divider.svg" width="100%" alt="">

<a id="tests"></a>

## <img src="assets/icon_tests.svg" width="30" alt="">&nbsp; Tests

```bash
cd connect4_minimax
python -m unittest discover -s tests
```

| Area | Tests | What is checked |
|---|:-:|---|
| Rules | 7 | Initial state, stacking, horizontal / vertical / diagonal wins, full column, draw |
| AI | 4 | Takes a winning move, blocks the opponent, answers in under 1.5 s, Hard beats Easy (fixed seed) |

<img src="assets/divider.svg" width="100%" alt="">

<div align="center">

**Team:** Adham Ashraf

</div>

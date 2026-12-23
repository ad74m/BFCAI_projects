# Connect Four AI

Connect Four is a two-player game: take turns dropping pieces into a board, and the first to get four in a row wins.

In this project you can play it against the computer. The AI uses **Minimax with alpha-beta pruning**: it looks several moves ahead, assumes you will answer with your best move, and picks the best move for itself.

Built for an Artificial Intelligence course project (2026/2027).

![The game window](assets/gui.png)

## Project idea

A good computer opponent cannot just pick any legal move. It has to look ahead, imagine the other player's replies, and choose the move with the best guaranteed result. That makes Connect Four a good AI exercise.

**Goal:** a Connect Four game with an AI opponent, three difficulty levels, and clean code that can be tested.

The project covers six objectives:

1. Model the game: state, moves, winner and score.
2. Search ahead with Minimax.
3. Skip useless branches with alpha-beta pruning.
4. Estimate who is winning in an unfinished game.
5. Offer Easy, Medium and Hard levels.
6. Provide a text interface, a window interface and unit tests.

## Game rules

- The board has 7 columns and 6 rows (42 cells).
- X (red) moves first, then O (yellow). Players take turns.
- A piece falls to the lowest empty cell in the chosen column.
- Four in a row wins: across, up or diagonal.
- If the board is full and nobody has four in a row, it is a draw.

## How to run

You only need Python 3. There are no libraries to install.

```bash
cd connect4_minimax

python main.py                      # play in the terminal
python main.py --gui                # play in a window
python run_gui.py                   # shortcut for the window
python main.py --rows 7 --cols 8    # use a bigger board
```

The board must be at least 4 × 4. On some Linux systems, the window version also needs `tkinter`:

```bash
sudo apt install python3-tk
```

## How to play

There are three modes: Human vs AI, AI vs AI, and Human vs Human.

- **Terminal:** choose the mode, the AI level and your side, then type a column number on each turn.
- **Window:** choose the mode, your side and the AI level, press **New game**, then click a column.

After each AI move, the terminal shows how many positions it searched and how long it took:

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

## How the AI works

### Key terms

| Term | Meaning |
|---|---|
| Depth | How many moves ahead the AI looks |
| MAX and MIN | X tries to get the highest score, O the lowest |
| Heuristic | An estimate of who is winning when the search stops early |
| Pruning | Skipping branches that cannot change the final choice |

### Minimax

1. **Generate:** list every column that is not full.
2. **Look ahead:** try each move, then each reply, until the game ends or the depth limit is reached.
3. **Score:** give each final position a number.
4. **Back up:** MAX keeps the highest value, MIN keeps the lowest. The AI plays the best move.

Example: MAX has three moves, and MIN has three replies to each.

| MAX's move | Scores after MIN's replies | MIN picks |
|---|---|--:|
| Left | 3, 12, 8 | 3 |
| Middle | 2, 4, 6 | 2 |
| Right | 14, 5, 2 | 2 |

MAX then picks the highest of 3, 2 and 2, so it plays the left move.

### Alpha-beta pruning

Alpha-beta gives the same answer as Minimax with less work.

In the example above, MAX already knows the left move is worth 3. The first reply to the middle move scores 2, so MIN can force 2 or less there. The other two replies (4 and 6) do not need to be checked.

The AI also tries the centre columns first, which helps it prune more.

### Scoring

A win scores 10,000 plus the remaining depth, a loss scores the same with a minus sign, and a draw scores 0. Adding the depth makes the AI win as soon as possible and delay a loss.

If the depth limit is reached first, the AI checks every line of 4 cells (69 lines on a 6 × 7 board):

| Pieces in the line | Score for X | Score for O |
|---|--:|--:|
| 1 | +1 | -1 |
| 2 | +5 | -5 |
| 3 | +25 | -25 |

A line that holds both X and O scores 0, because nobody can complete it. Each piece in the centre column adds another 3 points (+3 for X, -3 for O).

## Difficulty levels

| Level | Moves ahead | Random moves | Positions searched | Time |
|---|--:|--:|--:|--:|
| Easy | 2 | 30% | 20 | 0.3 ms |
| Medium | 4 | none | 172 | 2 ms |
| Hard | 6 | none | 1,319 | 15 ms |

Positions and time are for the first move on a 6 × 7 board, when a search is run. Time depends on your computer.

## Why alpha-beta matters

Positions searched for the first move:

| Depth | Plain Minimax | With alpha-beta | Difference |
|--:|--:|--:|--:|
| 4 | 2,800 | 172 | 16× fewer |
| 5 | 19,607 | 674 | 29× fewer |
| 6 | 137,256 | 1,319 | 104× fewer |

At depth 6, the search time drops from about 2.9 seconds to about 0.015 seconds.

## Project structure

The project has 10 Python files (565 lines) and uses no external libraries.

| File | What it does |
|---|---|
| `game_interface.py` | Lists the functions a game must provide to the AI |
| `connect_four.py` | Game rules, win detection and scoring |
| `minimax.py` | Minimax with alpha-beta pruning |
| `players.py` | Human player, AI player and difficulty levels |
| `game_runner.py` | Game loop for the terminal |
| `cli.py` | Terminal interface |
| `gui.py` | Window interface |
| `main.py` | Starts the game and reads the options |
| `run_gui.py` | Shortcut for the window interface |
| `tests/test_game.py` | Unit tests |

The rules, the AI and the interfaces are kept in separate files. The AI never reads the board directly. It only uses these functions:

`initial_state`, `player`, `actions`, `result`, `is_terminal`, `utility`, `evaluate`

This means it can play another two-player, turn-based game with no chance involved, if that game provides the same functions.

## How to test

```bash
python -m unittest discover -s tests
```

There are 11 tests:

- **Rules (7):** the starting board, piece stacking, horizontal, vertical and diagonal wins, a full column, and a draw.
- **AI (4):** takes a winning move, blocks the opponent, answers in under 1.5 seconds, and Hard beats Easy (with a fixed random seed).

## Team

Adham Ashraf

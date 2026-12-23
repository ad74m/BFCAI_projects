# Connect Four with a Minimax AI

Artificial Intelligence course project, 2026/2027.
A complete Connect Four game with an AI opponent that plays with Minimax search and
alpha-beta pruning, three difficulty levels, a command-line interface and a graphical one.

Python 3.10 or newer. Standard library only (tkinter ships with Python), so there is
nothing to install.

## Run it

```bash
python main.py                          # text game (the required deliverable)
python run_gui.py                       # window game (bonus)
python main.py --gui                    # same window, from main.py
python main.py --rows 7 --cols 8        # a larger board than the standard 6 x 7
python -m unittest discover -s tests    # 11 unit tests
```

`main.py` asks for the game mode first:

1. **Human vs AI** - choose the AI level, then your side (X moves first).
2. **AI vs AI** - choose a level for each side.
3. **Human vs Human** - two players on the same keyboard.

Inside a game you type a column number (1-7). Illegal input is rejected with a clear
message: not a number, outside the board, or a full column. After every AI move the
number of searched positions and the time are printed, which is useful in the discussion.

## Files

| File | Role | Lines |
| --- | --- | --- |
| `game_interface.py` | The contract: the abstract `Game` class every game must implement | 42 |
| `connect_four.py` | The rules: state, legal moves, result, terminal test, utility, heuristic | 106 |
| `minimax.py` | The AI: Minimax with alpha-beta pruning, node and time counters | 69 |
| `players.py` | A human player and an AI player behind one method, `choose_action` | 42 |
| `game_runner.py` | The game loop, independent of any interface | 18 |
| `main.py` | Entry point: reads the options and starts the CLI or the GUI | 25 |
| `run_gui.py` | Shortcut that opens the GUI with the default board | 6 |
| `cli.py` | The text interface: board drawing, menus, the three modes | 61 |
| `gui.py` | The window interface (bonus), built with tkinter | 105 |
| `tests/test_game.py` | 11 unit tests: rules and AI | 91 |

565 lines of Python in total.

## How the game is represented

A state is a `namedtuple` with four fields:

- `board` - a tuple of rows, each row a tuple of cells, row 0 at the top. Immutable, so a
  search never changes a state it is looking at.
- `to_move` - `MAX` ("X") or `MIN` ("O").
- `winner` - `MAX`, `MIN` or `None`.
- `filled` - how many pieces are on the board, which makes the draw test one comparison.

A move is a column index (0-based). The piece falls to the lowest empty cell of that
column. The win test only looks at the four directions through the piece that was just
placed, so it costs almost nothing.

## How the AI works

`MinimaxAI.choose_action` runs `_best_action` at the root and `_minimax` below it.
Every node asks the game only through the `Game` interface (`actions`, `result`,
`is_terminal`, `utility`, `evaluate`), so the search knows nothing about Connect Four.

- **Terminal nodes** return `utility * (10_000 + depth)`, so a win is worth far more than
  any heuristic score, and a faster win beats a slower one.
- **At the depth limit** the heuristic `evaluate` scores every window of four cells that
  only one player can still complete (1, 5 and 25 for one, two and three pieces) plus a
  small bonus for the centre column.
- **Alpha-beta pruning** cuts a branch as soon as it cannot change the choice above it.
  Columns are tried from the centre outwards, which makes the pruning much stronger.

Difficulty is just how far ahead the AI looks:

| Level | Depth | Random moves | Positions searched (first move) |
| --- | --- | --- | --- |
| Easy | 2 | 30% | 20 |
| Medium | 4 | none | 172 |
| Hard | 6 | none | 1,319 |

Plain Minimax would search 2,800, 19,607 and 137,256 positions at those depths; alpha-beta
finds the same move with 16x, 29x and 104x less work. Every level answers in milliseconds,
well inside the one second the brief asks for.

## Design

Three layers, each replaceable on its own:

1. **Rules** - `connect_four.py` implements `game_interface.py`.
2. **Search** - `minimax.py` talks to the interface only, so it would play Tic-Tac-Toe or
   Checkers with no change.
3. **Presentation** - `cli.py` and `gui.py` both use `game_runner.play_game` and the same
   player objects.

That separation is what the brief asks for: the AI must work only through the game
interface, and the interface must show the state after every move, reject illegal moves
and announce the winner.

## Tests

`python -m unittest discover -s tests` runs 11 tests:

- **Rules** (7): initial state, pieces stack, horizontal win, vertical win for O, diagonal
  win, a full column is illegal, and a draw on a 4x4 board.
- **AI** (4): it takes a winning move, it blocks the opponent's win, every level answers in
  under 1.5 s, and Hard beats Easy in a full game with a fixed random seed.

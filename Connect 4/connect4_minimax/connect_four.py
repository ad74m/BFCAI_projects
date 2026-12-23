"""Connect Four: the game rules (state, actions, result, terminal test, utility)."""
from collections import namedtuple

from game_interface import Game, MAX, MIN

EMPTY = " "

# board : tuple of rows (row 0 is the TOP row), each row is a tuple of cells
# to_move: MAX or MIN       winner: MAX / MIN / None      filled: pieces on board
State = namedtuple("State", "board to_move winner filled")

DIRECTIONS = ((0, 1), (1, 0), (1, 1), (1, -1))


class ConnectFour(Game):
    def __init__(self, rows=6, cols=7, win_length=4):
        if rows < 4 or cols < 4 or win_length < 3:
            raise ValueError("Board must be at least 4x4 and win_length at least 3.")
        self.rows, self.cols, self.win_length = rows, cols, win_length
        # Try the centre columns first: it makes the pruning much more effective.
        self._order = sorted(range(cols), key=lambda c: abs(c - (cols - 1) / 2))
        self._windows = self._build_windows()

    # ---------------- Game interface ----------------
    def initial_state(self):
        board = tuple((EMPTY,) * self.cols for _ in range(self.rows))
        return State(board, MAX, None, 0)

    def player(self, state):
        return state.to_move

    def actions(self, state):
        """A legal action is a column index (0-based) whose top cell is empty."""
        if self.is_terminal(state):
            return []
        return [c for c in self._order if state.board[0][c] == EMPTY]

    def result(self, state, action):
        if action not in self.actions(state):
            raise ValueError(f"Illegal move: column {action + 1}")
        row = self._landing_row(state.board, action)
        piece = state.to_move
        new_row = state.board[row][:action] + (piece,) + state.board[row][action + 1:]
        board = state.board[:row] + (new_row,) + state.board[row + 1:]
        winner = piece if self._makes_line(board, row, action, piece) else None
        return State(board, MIN if piece == MAX else MAX, winner, state.filled + 1)

    def is_terminal(self, state):
        return state.winner is not None or state.filled == self.rows * self.cols

    def utility(self, state):
        if state.winner == MAX:
            return 1
        if state.winner == MIN:
            return -1
        return 0

    def evaluate(self, state):
        """Score every window of 4 cells that only one player can still complete."""
        score = 0
        for window in self._windows:
            cells = [state.board[r][c] for r, c in window]
            x, o = cells.count(MAX), cells.count(MIN)
            if x and not o:
                score += 5 ** (x - 1)
            elif o and not x:
                score -= 5 ** (o - 1)
        centre = self.cols // 2
        for r in range(self.rows):
            if state.board[r][centre] == MAX:
                score += 3
            elif state.board[r][centre] == MIN:
                score -= 3
        return score

    # ---------------- helpers ----------------
    def _landing_row(self, board, col):
        for r in range(self.rows - 1, -1, -1):
            if board[r][col] == EMPTY:
                return r

    def _in_bounds(self, r, c):
        return 0 <= r < self.rows and 0 <= c < self.cols

    def _makes_line(self, board, row, col, piece):
        """Does the piece just placed at (row, col) complete a line?"""
        for dr, dc in DIRECTIONS:
            count = 1
            for sign in (1, -1):
                r, c = row + sign * dr, col + sign * dc
                while self._in_bounds(r, c) and board[r][c] == piece:
                    count += 1
                    r, c = r + sign * dr, c + sign * dc
            if count >= self.win_length:
                return True
        return False

    def _build_windows(self):
        windows = []
        for r in range(self.rows):
            for c in range(self.cols):
                for dr, dc in DIRECTIONS:
                    end_r, end_c = r + dr * (self.win_length - 1), c + dc * (self.win_length - 1)
                    if self._in_bounds(end_r, end_c):
                        windows.append([(r + dr * k, c + dc * k) for k in range(self.win_length)])
        return windows

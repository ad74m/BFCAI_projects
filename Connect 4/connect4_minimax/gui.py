"""Graphical interface (bonus) built with tkinter. Same game + AI as the CLI."""
import tkinter as tk
from tkinter import ttk

from game_interface import MAX, MIN
from players import LEVELS, AIPlayer

CELL = 80
BG, BOARD, EMPTY_C = "#1e1e2e", "#2d3a8c", "#12121f"
COLORS = {MAX: "#e8506a", MIN: "#f0b429"}  # X = red, O = yellow
MODES = ["Human vs AI", "AI vs AI", "Human vs Human"]


class Connect4App:
    def __init__(self, root, game):
        self.root, self.game = root, game
        root.title("Connect Four - Minimax")
        root.configure(bg=BG)
        root.resizable(False, False)
        self.mode = tk.StringVar(value=MODES[0])
        self.level_x = tk.StringVar(value="medium")
        self.level_o = tk.StringVar(value="medium")
        self.side = tk.StringVar(value="X (first)")
        self._build_controls()
        self.canvas = tk.Canvas(root, width=game.cols * CELL, height=game.rows * CELL,
                                bg=BOARD, highlightthickness=0)
        self.canvas.pack(padx=10, pady=6)
        self.canvas.bind("<Button-1>", self.on_click)
        self.status = tk.Label(root, text="", bg=BG, fg="white", font=("Arial", 13, "bold"))
        self.status.pack(pady=(0, 10))
        self.job = None
        self.new_game()

    def _build_controls(self):
        bar = tk.Frame(self.root, bg=BG)
        bar.pack(padx=10, pady=(10, 0))
        def menu(label, var, values):
            tk.Label(bar, text=label, bg=BG, fg="white").pack(side="left", padx=(8, 2))
            ttk.Combobox(bar, textvariable=var, values=values, state="readonly", width=12).pack(side="left")
        menu("Mode", self.mode, MODES)
        menu("You play", self.side, ["X (first)", "O (second)"])
        menu("AI X", self.level_x, list(LEVELS))
        menu("AI O", self.level_o, list(LEVELS))
        tk.Button(bar, text="New game", command=self.new_game).pack(side="left", padx=10)

    # ---------- game flow ----------
    def new_game(self):
        if self.job:
            self.root.after_cancel(self.job)
        self.state = self.game.initial_state()
        mode = self.mode.get()
        human_side = MAX if self.side.get().startswith("X") else MIN
        self.humans = {"Human vs AI": {human_side}, "AI vs AI": set(), "Human vs Human": {MAX, MIN}}[mode]
        self.ai = {}
        for side, var in ((MAX, self.level_x), (MIN, self.level_o)):
            if side not in self.humans:
                self.ai[side] = AIPlayer(self.game, var.get())
        self.draw()
        self.next_turn()

    def next_turn(self):
        if self.game.is_terminal(self.state):
            w = self.state.winner
            self.status.config(text=f"{w} wins!" if w else "It's a draw!")
            return
        side = self.game.player(self.state)
        if side in self.humans:
            self.status.config(text=f"Your turn ({side}) - click a column")
        else:
            self.status.config(text=f"{self.ai[side].name} is thinking...")
            self.job = self.root.after(400, self.ai_move)

    def ai_move(self):
        side = self.game.player(self.state)
        self.play(self.ai[side].choose_action(self.state))

    def on_click(self, event):
        if self.game.is_terminal(self.state) or self.game.player(self.state) not in self.humans:
            return
        col = event.x // CELL
        if col in self.game.actions(self.state):
            self.play(col)
        else:
            self.status.config(text="That column is full - pick another one")

    def play(self, col):
        self.state = self.game.result(self.state, col)
        self.draw()
        self.next_turn()

    def draw(self):
        cv = self.canvas
        cv.delete("all")
        for r in range(self.game.rows):
            for c in range(self.game.cols):
                piece = self.state.board[r][c]
                color = COLORS.get(piece, EMPTY_C)
                x, y = c * CELL, r * CELL
                cv.create_oval(x + 8, y + 8, x + CELL - 8, y + CELL - 8, fill=color, outline="")


def run_gui(game):
    root = tk.Tk()
    Connect4App(root, game)
    root.mainloop()

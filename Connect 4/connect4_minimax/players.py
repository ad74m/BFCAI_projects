"""Players: a human who types a column, or an AI that uses Minimax."""
from collections import namedtuple

from minimax import MinimaxAI

Level = namedtuple("Level", "depth mistake_rate")

# Difficulty = how far the AI looks ahead (+ a chance of a random move for easy).
LEVELS = {
    "easy": Level(depth=2, mistake_rate=0.3),
    "medium": Level(depth=4, mistake_rate=0.0),
    "hard": Level(depth=6, mistake_rate=0.0),
}


class HumanPlayer:
    def __init__(self, game, name="Human", ask=input, tell=print):
        self.game, self.name, self.ask, self.tell = game, name, ask, tell

    def choose_action(self, state):
        legal = self.game.actions(state)
        while True:
            text = self.ask(f"{self.name} - choose a column (1-{self.game.cols}): ").strip()
            if not text.isdigit():
                self.tell("Please type a column number.")
            elif not 1 <= int(text) <= self.game.cols:
                self.tell(f"Column must be between 1 and {self.game.cols}.")
            elif int(text) - 1 not in legal:
                self.tell("That column is full. Try another one.")
            else:
                return int(text) - 1


class AIPlayer:
    def __init__(self, game, level="medium"):
        self.level = level
        self.name = f"AI ({level})"
        cfg = LEVELS[level]
        self.engine = MinimaxAI(game, cfg.depth, cfg.mistake_rate)

    def choose_action(self, state):
        return self.engine.choose_action(state)

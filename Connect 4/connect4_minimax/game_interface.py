"""Game interface: the ONLY thing the AI is allowed to know about a game.

Any two-player, turn-based, deterministic game can be plugged into the
Minimax search by implementing this class.  The search code never touches
the board directly, so the game rules and the AI stay completely separate.
"""
from abc import ABC, abstractmethod

# The two players.  MAX (the first player) tries to maximize the utility,
# MIN tries to minimize it.
MAX, MIN = "X", "O"


class Game(ABC):
    @abstractmethod
    def initial_state(self):
        """Return the starting state (MAX moves first)."""

    @abstractmethod
    def player(self, state):
        """Return whose turn it is in `state`: MAX or MIN."""

    @abstractmethod
    def actions(self, state):
        """Return the list of legal actions in `state` (empty if terminal)."""

    @abstractmethod
    def result(self, state, action):
        """Return the NEW state after `action` (the old state is unchanged)."""

    @abstractmethod
    def is_terminal(self, state):
        """Terminal test: True when the game is over."""

    @abstractmethod
    def utility(self, state):
        """Utility of a terminal state: +1 MAX wins, -1 MIN wins, 0 draw."""

    @abstractmethod
    def evaluate(self, state):
        """Heuristic estimate for a NON-terminal state (positive = good for MAX).
        Used when the search reaches its depth limit."""

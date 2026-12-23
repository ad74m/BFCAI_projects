"""Minimax search (with alpha-beta pruning) - works through the Game interface only."""
import math
import random
import time

from game_interface import MAX

WIN_VALUE = 10_000  # bigger than any heuristic score, so real wins/losses dominate


class MinimaxAI:
    def __init__(self, game, depth, mistake_rate=0.0):
        self.game = game
        self.depth = depth                # how many plies the AI looks ahead
        self.mistake_rate = mistake_rate  # chance of a random move (used for "easy")
        self.nodes = 0                    # statistics of the last search
        self.last_time = 0.0

    def choose_action(self, state):
        start = time.perf_counter()
        self.nodes = 0
        actions = self.game.actions(state)
        if self.mistake_rate and random.random() < self.mistake_rate:
            action = random.choice(actions)
        else:
            action = self._best_action(state, actions)
        self.last_time = time.perf_counter() - start
        return action

    def _best_action(self, state, actions):
        maximizing = self.game.player(state) == MAX
        alpha, beta = -math.inf, math.inf
        best_action = actions[0]
        best_value = -math.inf if maximizing else math.inf
        for action in actions:
            value = self._minimax(self.game.result(state, action), self.depth - 1, alpha, beta)
            if maximizing and value > best_value:
                best_value, best_action = value, action
                alpha = max(alpha, value)
            elif not maximizing and value < best_value:
                best_value, best_action = value, action
                beta = min(beta, value)
        return best_action

    def _minimax(self, state, depth, alpha, beta):
        self.nodes += 1
        game = self.game
        if game.is_terminal(state):
            # "+ depth" prefers faster wins and slower losses
            return game.utility(state) * (WIN_VALUE + depth)
        if depth == 0:
            return game.evaluate(state)

        if game.player(state) == MAX:
            value = -math.inf
            for action in game.actions(state):
                value = max(value, self._minimax(game.result(state, action), depth - 1, alpha, beta))
                alpha = max(alpha, value)
                if alpha >= beta:  # pruning: MIN will never allow this branch
                    break
            return value

        value = math.inf
        for action in game.actions(state):
            value = min(value, self._minimax(game.result(state, action), depth - 1, alpha, beta))
            beta = min(beta, value)
            if alpha >= beta:  # pruning: MAX will never allow this branch
                break
        return value

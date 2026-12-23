import os, random, sys, time, unittest
sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from connect_four import ConnectFour
from game_interface import MAX, MIN
from minimax import MinimaxAI
from players import AIPlayer, LEVELS


def play(game, columns):
    state = game.initial_state()
    for c in columns:
        state = game.result(state, c)
    return state


class RulesTests(unittest.TestCase):
    def setUp(self):
        self.g = ConnectFour()

    def test_initial_state(self):
        s = self.g.initial_state()
        self.assertEqual(self.g.player(s), MAX)
        self.assertEqual(len(self.g.actions(s)), 7)
        self.assertFalse(self.g.is_terminal(s))

    def test_pieces_stack(self):
        s = play(self.g, [0, 0])
        self.assertEqual(s.board[5][0], MAX)
        self.assertEqual(s.board[4][0], MIN)

    def test_horizontal_win(self):
        s = play(self.g, [0, 0, 1, 1, 2, 2, 3])
        self.assertTrue(self.g.is_terminal(s))
        self.assertEqual(self.g.utility(s), 1)

    def test_vertical_win_for_min(self):
        s = play(self.g, [0, 1, 0, 1, 0, 1, 2, 1])
        self.assertEqual(self.g.utility(s), -1)

    def test_diagonal_win(self):
        s = play(self.g, [0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3])
        self.assertEqual(s.winner, MAX)

    def test_full_column_is_illegal(self):
        s = play(self.g, [0] * 6)
        self.assertNotIn(0, self.g.actions(s))
        with self.assertRaises(ValueError):
            self.g.result(s, 0)

    def test_draw(self):
        # fill the board with a pattern that has no four in a row
        g = ConnectFour(4, 4)
        s = play(g, [0, 1, 0, 1, 1, 0, 1, 0, 2, 3, 2, 3, 3, 2, 3, 2])
        self.assertTrue(g.is_terminal(s))
        self.assertEqual(g.utility(s), 0)


class AITests(unittest.TestCase):
    def setUp(self):
        self.g = ConnectFour()

    def test_takes_winning_move(self):
        s = play(self.g, [0, 6, 1, 6, 2, 5])           # X can win in column 3
        self.assertEqual(MinimaxAI(self.g, 3).choose_action(s), 3)

    def test_blocks_opponent_win(self):
        s = play(self.g, [0, 6, 1, 6, 2])              # O must block column 3
        self.assertEqual(self.g.player(s), MIN)
        self.assertEqual(MinimaxAI(self.g, 3).choose_action(s), 3)

    def test_response_time_all_levels(self):
        s = play(self.g, [3, 3, 2, 4])
        for level in LEVELS:
            ai = AIPlayer(self.g, level)
            start = time.perf_counter()
            ai.choose_action(s)
            self.assertLess(time.perf_counter() - start, 1.5, level)

    def test_hard_beats_easy(self):
        random.seed(1)
        hard, easy = AIPlayer(self.g, "hard"), AIPlayer(self.g, "easy")
        s = self.g.initial_state()
        while not self.g.is_terminal(s):
            p = hard if self.g.player(s) == MAX else easy
            s = self.g.result(s, p.choose_action(s))
        self.assertEqual(s.winner, MAX)


if __name__ == "__main__":
    unittest.main()

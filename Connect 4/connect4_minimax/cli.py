"""Command-line interface: menus, board display and the three game modes."""
from connect_four import EMPTY
from game_interface import MAX, MIN
from game_runner import play_game
from players import LEVELS, AIPlayer, HumanPlayer


def render_board(game, state):
    header = "  " + "   ".join(str(c + 1) for c in range(game.cols))
    rows = ["| " + " | ".join(cell for cell in row) + " |" for row in state.board]
    return "\n" + header + "\n" + "\n".join(rows) + "\n" + "+---" * game.cols + "+"


def ask_choice(prompt, options):
    """options: list of labels. Returns the 0-based index chosen."""
    for i, label in enumerate(options, 1):
        print(f"  {i}) {label}")
    while True:
        text = input(prompt).strip()
        if text.isdigit() and 1 <= int(text) <= len(options):
            return int(text) - 1
        print("Invalid choice, try again.")


def ask_level(who):
    print(f"Difficulty for {who}:")
    return list(LEVELS)[ask_choice("Level: ", [f"{n} (looks {c.depth} moves ahead)" for n, c in LEVELS.items()])]


def build_players(game):
    print("Game mode:")
    mode = ask_choice("Mode: ", ["Human vs AI", "AI vs AI", "Human vs Human"])
    if mode == 0:
        level = ask_level("the AI")
        print("You play as:")
        side = ask_choice("Side: ", ["X (moves first)", "O (moves second)"])
        human, ai = (MAX, MIN) if side == 0 else (MIN, MAX)
        return {human: HumanPlayer(game, f"You ({human})"), ai: AIPlayer(game, level)}
    if mode == 1:
        return {MAX: AIPlayer(game, ask_level("player X")), MIN: AIPlayer(game, ask_level("player O"))}
    return {MAX: HumanPlayer(game, "Player X"), MIN: HumanPlayer(game, "Player O")}


def run_cli(game):
    print("=== Connect Four (Minimax AI) ===")
    players = build_players(game)

    def on_move(state, mover, action):
        if mover:
            ai = players[mover]
            note = ""
            if hasattr(ai, "engine"):
                note = f"  [{ai.engine.nodes} nodes, {ai.engine.last_time:.2f}s]"
            print(f"\n{ai.name} plays column {action + 1}{note}")
        print(render_board(game, state))

    final = play_game(game, players, on_move)
    if final.winner:
        print(f"\n{players[final.winner].name} wins!")
    else:
        print("\nIt's a draw!")

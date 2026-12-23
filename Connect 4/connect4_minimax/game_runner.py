"""Runs one game from start to finish. Independent of any user interface."""


def play_game(game, players, on_move=None):
    """players: {MAX: player, MIN: player}.  on_move(state, mover, action) is
    called after every move so a UI can redraw.  Returns the final state."""
    state = game.initial_state()
    if on_move:
        on_move(state, None, None)
    while not game.is_terminal(state):
        mover = game.player(state)
        action = players[mover].choose_action(state)
        if action not in game.actions(state):
            raise ValueError(f"{players[mover].name} chose an illegal move")
        state = game.result(state, action)
        if on_move:
            on_move(state, mover, action)
    return state

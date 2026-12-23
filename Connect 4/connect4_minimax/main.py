"""Entry point.   python main.py          -> command-line game
                  python main.py --gui    -> graphical game (bonus)
                  python main.py --rows 7 --cols 8   -> bigger board"""
import argparse

from connect_four import ConnectFour


def main():
    parser = argparse.ArgumentParser(description="Connect Four with a Minimax AI")
    parser.add_argument("--gui", action="store_true", help="open the graphical interface")
    parser.add_argument("--rows", type=int, default=6)
    parser.add_argument("--cols", type=int, default=7)
    args = parser.parse_args()
    game = ConnectFour(args.rows, args.cols)
    if args.gui:
        from gui import run_gui
        run_gui(game)
    else:
        from cli import run_cli
        run_cli(game)


if __name__ == "__main__":
    main()

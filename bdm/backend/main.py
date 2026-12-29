from src.shared.startup import hosted_app


def load_app():
    from src.application import create_app

    return create_app()


app = hosted_app(load_app, "bdm")

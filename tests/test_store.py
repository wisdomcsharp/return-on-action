"""Team storage: one shared space per demo password."""
import store


def test_the_same_password_always_maps_to_the_same_team():
    assert store.team_for("abc") == store.team_for("abc")


def test_different_passwords_never_share_a_team():
    assert store.team_for("abc") != store.team_for("abd")
    assert store.team_for("") == "local"

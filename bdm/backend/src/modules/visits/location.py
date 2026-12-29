from ..planning.service import distance


REVIEW_RADIUS_M = 50
MAX_ACCURACY_M = 30
MAX_CAPTURE_OFFSET_S = 30


def counter_identity(card, shop_code, registered_cards):
    registered = registered_cards.get(shop_code)
    if registered is not None:
        return "Shop card" if card == registered else None
    if card.upper() == shop_code.upper() and card not in registered_cards.values():
        return "Shop number"
    return None


def compare_location(pin, point, accuracy, radius):
    metres = distance(pin, point)
    nearest = max(0, metres - accuracy)
    farthest = metres + accuracy
    if nearest > radius:
        relationship = "outside"
    elif farthest <= radius:
        relationship = "within"
    else:
        relationship = "overlap"
    return dict(distance_m=metres, nearest_m=nearest, farthest_m=farthest, relationship=relationship)


def public_result(result):
    return {key: value for key, value in result.items() if key != "location_snapshot"}

from ..planning.service import distance


REVIEW_RADIUS_M = 50
MAX_ACCURACY_M = 30
MAX_CAPTURE_OFFSET_S = 30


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

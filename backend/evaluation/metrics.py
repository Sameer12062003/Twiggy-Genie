from typing import Any


METRIC_KEYS = [
    "intent_success",
    "dietary_compliance",
    "allergen_safety",
    "budget_compliance",
    "confirmation_compliance",
    "tool_execution_success",
]


def calculate_rate(results: list[dict[str, Any]], key: str) -> float:
    """
    Calculate the percentage of passed checks.
    Missing or untested checks are excluded.
    """
    values = [
        result[key]
        for result in results
        if result.get(key) is not None
    ]

    if not values:
        return 0.0

    passed = sum(value is True for value in values)
    return round((passed / len(values)) * 100, 2)


def calculate_metrics(results: list[dict[str, Any]]) -> dict:
    """
    Generate aggregate evaluation metrics.
    """
    total = len(results)

    if total == 0:
        return {
            "total_intents": 0,
            "passed_intents": 0,
            "failed_intents": 0,
            "intent_success_rate": 0.0,
            "average_latency_seconds": 0.0,
            "metrics": {},
        }

    passed = sum(
        result.get("passed") is True
        for result in results
    )

    latency_values = [
        result["latency_seconds"]
        for result in results
        if isinstance(result.get("latency_seconds"), (int, float))
    ]

    average_latency = (
        sum(latency_values) / len(latency_values)
        if latency_values else 0.0
    )

    return {
        "total_intents": total,
        "passed_intents": passed,
        "failed_intents": total - passed,
        "intent_success_rate": round(
            (passed / total) * 100, 2
        ),
        "average_latency_seconds": round(
            average_latency, 3
        ),
        "metrics": {
            key: calculate_rate(results, key)
            for key in METRIC_KEYS
        },
    }

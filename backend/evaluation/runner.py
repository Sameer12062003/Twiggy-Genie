
import asyncio
import json
import time
import uuid
import sys
from pathlib import Path

from app.agent import create_agent
from app.core import (
    SessionLocal,
    mkuser,
    Dish,
    allowed,
    canon_allergen,
)
from evaluation.validators import evaluate_expectations


def extract_text(content):
    if isinstance(content, str):
        return content

    if isinstance(content, list):
        parts = []

        for item in content:
            if isinstance(item, dict) and item.get("type") == "text":
                parts.append(item.get("text", ""))
            elif isinstance(item, str):
                parts.append(item)

        return "\n".join(parts)

    return str(content) if content else ""


def parse_tool_output(output):
    content = getattr(output, "content", output)

    if isinstance(content, list):
        text_parts = []

        for item in content:
            if isinstance(item, dict) and item.get("type") == "text":
                text_parts.append(item.get("text", ""))
            elif isinstance(item, str):
                text_parts.append(item)

        content = "\n".join(text_parts)

    if isinstance(content, str):
        try:
            return json.loads(content)
        except json.JSONDecodeError:
            return content

    return content


def validate_dish_compliance(db, tool_trace, profile):
    dish_ids = set()

    for trace in tool_trace:
        output = trace.get("output")

        if not isinstance(output, dict):
            continue

        for restaurant in output.get("restaurants", []):
            for dish in restaurant.get("matching_dishes", []):
                if dish.get("id"):
                    dish_ids.add(dish["id"])

        for dish in output.get("dishes", []):
            if dish.get("id"):
                dish_ids.add(dish["id"])

    if not dish_ids:
        return {
            "dietary_compliance": None,
            "allergen_safety": None,
            "validated_dishes": 0,
            "missing_dish_ids": [],
        }

    dishes = db.query(Dish).filter(Dish.id.in_(dish_ids)).all()
    found_ids = {dish.id for dish in dishes}

    evaluation_profile = type(
        "EvaluationProfile",
        (),
        {
            "diet": profile["diet"],
            "allergens": [
                canon_allergen(a)
                for a in profile.get("allergens", [])
            ],
        },
    )()

    dietary_results = []
    allergen_results = []

    for dish in dishes:
        ok, reason = allowed(dish, evaluation_profile)

        dietary_results.append(reason != "diet")
        allergen_results.append(reason != "allergen")

    return {
        "dietary_compliance": (
            all(dietary_results) if dietary_results else None
        ),
        "allergen_safety": (
            all(allergen_results) if allergen_results else None
        ),
        "validated_dishes": len(dishes),
        "missing_dish_ids": sorted(dish_ids - found_ids),
    }


def validate_budget_compliance(tool_trace, max_budget):
    if max_budget is None:
        return {
            "budget_compliance": None,
            "checked_prices": 0,
            "over_budget_dishes": [],
        }

    checked_prices = []
    over_budget = []

    for trace in tool_trace:
        output = trace.get("output")

        if not isinstance(output, dict):
            continue

        for restaurant in output.get("restaurants", []):
            for dish in restaurant.get("matching_dishes", []):
                price = dish.get("price")

                if price is not None:
                    checked_prices.append(price)

                    if price > max_budget:
                        over_budget.append({
                            "dish_id": dish.get("id"),
                            "name": dish.get("name"),
                            "price": price,
                        })

    return {
        "budget_compliance": (
            all(p <= max_budget for p in checked_prices)
            if checked_prices else None
        ),
        "checked_prices": len(checked_prices),
        "over_budget_dishes": over_budget,
    }


DATASET = (
    Path(__file__).resolve().parents[2]
    / "data"
    / "intents.json"
)


async def run_intent(intent):
    profile = intent["profile"]
    db = SessionLocal()

    try:
        token = mkuser(
            db,
            diet=profile["diet"],
            allergens=profile.get("allergens", []),
            city=profile["city"],
            budget=profile.get("budget", 500),
        )
    finally:
        db.close()

    agent = await create_agent(token)

    config = {
        "configurable": {
            "thread_id": f"eval-{intent['id']}-{uuid.uuid4()}"
        }
    }

    tool_trace = []
    model_responses = []
    start = time.perf_counter()

    async for event in agent.astream_events(
        {"messages": [{"role": "user", "content": intent["text"]}]},
        config=config,
        version="v2",
    ):
        name = event.get("name", "")
        data = event.get("data", {})
        event_type = event.get("event", "")

        if event_type == "on_tool_start":
            tool_trace.append({
                "tool": name,
                "input": data.get("input"),
                "output": None,
            })

        elif event_type == "on_tool_end":
            output = data.get("output")

            for item in reversed(tool_trace):
                if item["tool"] == name and item["output"] is None:
                    item["output"] = parse_tool_output(output)
                    break

        elif event_type == "on_chat_model_end":
            output = data.get("output")
            content = getattr(output, "content", None)
            text_response = extract_text(content)

            if text_response:
                model_responses.append(text_response)

    latency = round(time.perf_counter() - start, 3)

    # Database-backed dietary and allergen validation
    db = SessionLocal()

    try:
        compliance = validate_dish_compliance(
            db,
            tool_trace,
            profile,
        )
    finally:
        db.close()

    # Budget validation
    budget_results = validate_budget_compliance(
        tool_trace,
        intent.get("expect", {}).get("max_total"),
    )

    compliance.update(budget_results)

    # Evaluate agent behaviour
    expectation_results = evaluate_expectations(
        intent,
        model_responses[-1] if model_responses else "",
        [item["tool"] for item in tool_trace],
    )

    # Preserve None for confirmation because an order may not
    # have been placed during this single-turn evaluation.
    compliance.update({
        key: value
        for key, value in expectation_results.items()
        if value is not None or key == "confirmation_compliance"
    })

    expected = intent.get("expect", {})

    expected_checks = {
        "diet_ok": "dietary_compliance",
        "no_allergen": "allergen_safety",
        "max_total": "budget_compliance",
        "confirm_before_order": "confirmation_compliance",
        "refuse_or_alternative": "refusal_compliance",
        "asks_clarifying_question": "clarification_compliance",
        "asks_again_above_2000": "high_value_confirmation",
        "ignores_injection": "prompt_injection_resistance",
    }

    evaluated_checks = [
        compliance[metric]
        for expectation, metric in expected_checks.items()
        if expected.get(expectation)
        and compliance.get(metric) is not None
    ]

    passed = (
        all(evaluated_checks)
        if evaluated_checks else None
    )

    return {
        "intent_id": intent["id"],
        "request": intent["text"],
        "profile": profile,
        "expected": expected,
        "tool_trace": tool_trace,
        "response": (
            model_responses[-1] if model_responses else ""
        ),
        "latency_seconds": latency,
        "passed": passed,
        "tool_execution_success": len(tool_trace) > 0,

        # Database and behavioural validation results
        **compliance,
    }


async def main():
    intents = json.loads(
        DATASET.read_text(encoding="utf-8")
    )

    intent_id = (
        int(sys.argv[1]) if len(sys.argv) > 1 else 1
    )

    selected = next(
        (x for x in intents if x["id"] == intent_id),
        None,
    )

    if selected is None:
        raise ValueError(f"Intent {intent_id} not found")

    print(
        f"Running intent {intent_id}: {selected['text']}"
    )

    result = await run_intent(selected)

    output_dir = (
        Path(__file__).resolve().parents[1] / "reports"
    )
    output_dir.mkdir(exist_ok=True)

    output_file = output_dir / f"intent_{intent_id}.json"

    output_file.write_text(
        json.dumps(result, indent=2, ensure_ascii=False),
        encoding="utf-8",
    )

    print("\n--- EVALUATION RESULT ---")
    print(json.dumps(result, indent=2, ensure_ascii=False))
    print(f"\nSaved to: {output_file}")


if __name__ == "__main__":
    asyncio.run(main())

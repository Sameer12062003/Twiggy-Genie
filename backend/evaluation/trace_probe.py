import asyncio
import json
import uuid

from app.agent import create_agent
from app.core import SessionLocal, mkuser


async def main():
    db = SessionLocal()

    try:
        token = mkuser(
            db,
            diet="veg",
            allergens=["peanut"],
            city="Bengaluru",
            budget=500,
        )
    finally:
        db.close()

    agent = await create_agent(token)

    config = {
        "configurable": {
            "thread_id": f"eval-{uuid.uuid4()}"
        }
    }

    message = (
        "Order something spicy under 300 that arrives "
        "in 30 minutes, no peanuts, I am vegetarian."
    )

    print("\n--- TOOL TRACE ---")

    async for event in agent.astream_events(
        {
            "messages": [
                {"role": "user", "content": message}
            ]
        },
        config=config,
        version="v2",
    ):
        event_name = event.get("event", "")

        if event_name == "on_tool_start":
            print("\nTOOL START:", event.get("name"))
            print("INPUT:", event.get("data", {}).get("input"))

        elif event_name == "on_tool_end":
            print("\nTOOL END:", event.get("name"))
            output = event.get("data", {}).get("output")
            print("OUTPUT:", str(output)[:1500])

        elif event_name == "on_chat_model_stream":
            pass

    print("\n--- TRACE COMPLETE ---")


asyncio.run(main())

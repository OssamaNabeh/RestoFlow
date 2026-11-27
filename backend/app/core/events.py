from __future__ import annotations

import asyncio
import json
from collections import defaultdict
from typing import Any, Generator

from app.core.config import settings


class SubscriptionStream:
    """
    Universal async subscription handle supporting ALL idiomatic consumption patterns:
    1. `async for msg in event_bus.subscribe("kds:branch"):`
    2. `sub = await event_bus.subscribe("kds:branch")` -> `async for msg in sub:` or `await sub.get()`
    3. `async with event_bus.subscribe("kds:branch") as sub:`
    """

    def __init__(self, bus: "EventBus", channel: str, queue: asyncio.Queue[dict[str, Any]]) -> None:
        self._bus = bus
        self.channel = channel
        self.queue = queue
        self._closed = False

    def __await__(self) -> Generator[Any, None, "SubscriptionStream"]:
        async def _ready() -> "SubscriptionStream":
            return self

        return _ready().__await__()

    def __aiter__(self) -> "SubscriptionStream":
        return self

    async def __anext__(self) -> dict[str, Any]:
        if self._closed:
            raise StopAsyncIteration
        try:
            return await self.queue.get()
        except asyncio.CancelledError:
            self.close()
            raise

    async def get(self) -> dict[str, Any]:
        return await self.queue.get()

    async def __aenter__(self) -> "SubscriptionStream":
        return self

    async def __aexit__(self, exc_type: Any, exc: Any, tb: Any) -> None:
        self.close()

    def close(self) -> None:
        if not self._closed:
            self._closed = True
            self._bus._unsubscribe(self.channel, self.queue)


class EventBus:
    """
    Hybrid Redis Pub/Sub + In-Memory asyncio.Queue fan-out event bus.
    Automatically uses Redis if REDIS_URL is configured and reachable,
    and seamlessly falls back to zero-config local asyncio queues.
    """

    def __init__(self) -> None:
        self._subscribers: dict[str, set[asyncio.Queue[dict[str, Any]]]] = defaultdict(set)
        self._redis_client: Any = None
        self._redis_checked: bool = False

    async def _get_redis(self) -> Any:
        if not settings.REDIS_URL:
            return None
        if self._redis_client is not None:
            return self._redis_client
        if self._redis_checked:
            return None
        self._redis_checked = True
        try:
            import redis.asyncio as aioredis

            client = aioredis.from_url(settings.REDIS_URL, decode_responses=True)
            await asyncio.wait_for(client.ping(), timeout=1.0)
            self._redis_client = client
            return client
        except Exception:
            self._redis_client = None
            return None

    async def publish(self, channel: str, payload: dict[str, Any]) -> int:
        serialized = json.loads(json.dumps(payload, default=str))
        envelope = {
            "channel": channel,
            **serialized,
        } if isinstance(serialized, dict) else {"channel": channel, "data": serialized}

        delivered = 0
        targets = list(self._subscribers.get(channel, set())) + list(
            self._subscribers.get("*", set())
        )
        for q in targets:
            try:
                q.put_nowait(envelope)
                delivered += 1
            except asyncio.QueueFull:
                pass

        redis_client = await self._get_redis()
        if redis_client is not None:
            try:
                await redis_client.publish(channel, json.dumps(envelope, default=str))
            except Exception:
                pass

        return delivered

    def subscribe(self, channel: str) -> SubscriptionStream:
        queue: asyncio.Queue[dict[str, Any]] = asyncio.Queue(maxsize=500)
        self._subscribers[channel].add(queue)
        return SubscriptionStream(self, channel, queue)

    def _unsubscribe(self, channel: str, queue: asyncio.Queue[dict[str, Any]]) -> None:
        subs = self._subscribers.get(channel)
        if subs and queue in subs:
            subs.remove(queue)
            if not subs:
                self._subscribers.pop(channel, None)


event_bus = EventBus()

"""What the app may ask about the signed-in account itself (M3-52.2).

One endpoint so far: whether the account pays to write. The answer is for
the token's user and nobody else, so nothing in the request names an
account; asking about somebody else's is not something the shape of this
allows rather than something it refuses.

The reply carries the flag and nothing around it: not where it came from,
not when it changed, not the account's id. A screen that shows one sentence
needs one boolean, and everything else would be the account's billing
history published back to a phone.
"""

from __future__ import annotations

from collections.abc import Iterator
from typing import Annotated

import httpx
from fastapi import APIRouter, Depends, HTTPException, status
from pydantic import BaseModel

from barline_api.auth import CurrentUser
from barline_api.entitlements import EntitlementStorage
from barline_api.postgrest import StorageError
from barline_api.settings import settings

router = APIRouter(prefix="/account", tags=["account"])


class Entitlement(BaseModel):
    paid: bool


def get_entitlements() -> Iterator[EntitlementStorage]:
    """The paid flag for this request. A yield dependency, so the client is closed whatever way the handler leaves."""
    s = settings()
    if not s.storage_configured or not s.rest_url or not s.service_role_key:
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE,
            "The API is not configured to read accounts (SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY unset).",
        )
    store = EntitlementStorage(s.rest_url, s.service_role_key)
    try:
        yield store
    finally:
        store.close()


Entitlements = Annotated[EntitlementStorage, Depends(get_entitlements)]


@router.get("/entitlement", response_model=Entitlement)
def read_entitlement(user_id: CurrentUser, store: Entitlements) -> Entitlement:
    """Whether the signed-in account pays to write. No row is the free answer."""
    try:
        return Entitlement(paid=store.is_paid(user_id))
    except StorageError as e:
        # Never a false. "This account is free" and "we could not ask" are different facts, and the
        # story that enforces a number has to be able to tell them apart.
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, f"The account store answered {e.status}.") from None
    except httpx.HTTPError:
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, "The account store could not be reached.") from None

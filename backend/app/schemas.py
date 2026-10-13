from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

Theme = Literal["system", "light", "dark"]
Week = Literal["odd", "even"]


class ScheduleOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    filename: str
    uploaded_at: datetime
    is_active: bool
    stats: dict


class ProfileBase(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    group_code: str | None = Field(default=None, max_length=30)
    subgroup: str | None = Field(default=None, max_length=10)
    theme: Theme = "system"
    locked: list[str] = Field(default_factory=list, max_length=500)

    @field_validator("name")
    @classmethod
    def _strip_name(cls, v: str) -> str:
        v = v.strip()
        if not v:
            raise ValueError("Numele nu poate fi gol")
        return v

    @field_validator("group_code", "subgroup")
    @classmethod
    def _empty_to_none(cls, v: str | None) -> str | None:
        return v.strip().upper() or None if v else None

    @field_validator("locked")
    @classmethod
    def _unique_locks(cls, v: list[str]) -> list[str]:
        return sorted({x for x in v if "|" in x and len(x) <= 200})


class ProfileCreate(ProfileBase):
    pass


class ProfileUpdate(BaseModel):
    name: str | None = Field(default=None, min_length=1, max_length=80)
    group_code: str | None = Field(default=None, max_length=30)
    subgroup: str | None = Field(default=None, max_length=10)
    theme: Theme | None = None
    locked: list[str] | None = Field(default=None, max_length=500)

    @field_validator("name")
    @classmethod
    def _strip_name(cls, v: str | None) -> str | None:
        if v is not None and not v.strip():
            raise ValueError("Numele nu poate fi gol")
        return v.strip() if v else v

    @field_validator("group_code", "subgroup")
    @classmethod
    def _empty_to_none(cls, v: str | None) -> str | None:
        return v.strip().upper() or None if v else None

    @field_validator("locked")
    @classmethod
    def _unique_locks(cls, v: list[str] | None) -> list[str] | None:
        return sorted({x for x in v if "|" in x and len(x) <= 200}) if v is not None else None


class ProfileOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    group_code: str | None
    subgroup: str | None
    theme: Theme
    locked: list[str]
    mandatory: list[str] = []
    created_at: datetime
    updated_at: datetime
    override_count: int = 0

    @field_validator("locked", "mandatory", mode="before")
    @classmethod
    def _none_to_list(cls, v):
        return v or []


class MandatoryCreate(BaseModel):
    session_id: int


class OverrideCreate(BaseModel):
    action: Literal["swap", "extra"]
    target_id: int
    source_id: int | None = None
    both_weeks: bool = False
    force: bool = False

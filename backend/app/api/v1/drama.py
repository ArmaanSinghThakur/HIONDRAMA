from fastapi import APIRouter, Depends, Path, Query, Request

from app.core.security import verify_internal_secret
from app.schemas.drama import DramaDetail
from app.services.metadata.catalog_aggregator import build_merged_drama_detail

router = APIRouter(
    prefix="/api/v1/drama",
    tags=["Drama Detail"],
    dependencies=[Depends(verify_internal_secret)],
)


@router.get("/{tmdb_id}", response_model=DramaDetail)
async def get_drama_details(
    request: Request,
    tmdb_id: int = Path(..., ge=1),
    season: int = Query(1, ge=1, le=50),
) -> DramaDetail:
    return await build_merged_drama_detail(request.app.state.http_client, tmdb_id, season_number=season)
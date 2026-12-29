from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.ege_specs import SUBJECT_SPECS
from app.db.session import get_db
from app.models import Subject, Topic
from app.schemas.subjects import KimStructureItem, SubjectOut, TopicTreeNode

router = APIRouter(prefix="/subjects", tags=["subjects"])


@router.get("", response_model=list[SubjectOut])
def list_subjects(db: Session = Depends(get_db)) -> list[SubjectOut]:
    subjects = db.scalars(select(Subject).order_by(Subject.id.asc())).all()
    result: list[SubjectOut] = []
    for subj in subjects:
        raw_structure = json.loads(subj.kim_structure_json or "[]")
        raw_scale = json.loads(subj.score_scale_json or "{}")
        spec = SUBJECT_SPECS.get(subj.slug)
        result.append(
            SubjectOut(
                id=subj.id,
                slug=subj.slug,
                title=subj.title,
                total_kim_tasks=subj.total_kim_tasks,
                max_primary_score=subj.max_primary_score,
                default_duration_min=subj.default_duration_min,
                scale_type=spec.scale_type if spec is not None else "test_100",
                kim_structure=[KimStructureItem(**item) for item in raw_structure],
                score_scale={str(k): int(v) for k, v in raw_scale.items()},
            )
        )
    return result


@router.get("/{slug}/topics", response_model=list[TopicTreeNode])
def get_subject_topics(slug: str, db: Session = Depends(get_db)) -> list[TopicTreeNode]:
    subject = db.scalar(select(Subject).where(Subject.slug == slug))
    if subject is None:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail=f"Предмет '{slug}' не найден",
        )

    topics = db.scalars(
        select(Topic)
        .where(Topic.subject_id == subject.id)
        .order_by(Topic.kes_code.asc(), Topic.id.asc())
    ).all()

    nodes_by_id: dict[int, TopicTreeNode] = {
        t.id: TopicTreeNode(
            id=t.id,
            kes_code=t.kes_code,
            title=t.title,
            parent_id=t.parent_id,
            children=[],
        )
        for t in topics
    }

    roots: list[TopicTreeNode] = []
    for t in topics:
        node = nodes_by_id[t.id]
        if t.parent_id is not None and t.parent_id in nodes_by_id:
            nodes_by_id[t.parent_id].children.append(node)
        else:
            roots.append(node)
    return roots

import pytest


def test_rejects_empty_duplicate_or_invalid_questions_before_calls():
    from graphen_sdk.questions.models import Question, validate_questions, QueryOptions
    for questions in ([], [Question(id="same", text="one"), Question(id="same", text="two")], [Question(id="é", text="one"), Question(id="e\u0301", text="two")]):
        with pytest.raises(ValueError):
            validate_questions(questions)
    with pytest.raises(ValueError):
        Question(id="id", text=" ")
    with pytest.raises(ValueError):
        QueryOptions(top_k=True)


def test_invalid_agent_budget_rejects_before_database():
    from graphen_sdk import Engine, Question, QueryOptions
    from graphen_sdk.retrieval.models import RetrievalConfigError
    from test_query import make_config
    config = make_config()
    retrieval = config.retrieval.model_copy(update={"agent": config.retrieval.agent.model_copy(update={"max_planned_tasks": 3})})
    config = config.model_copy(update={"versioning": config.versioning.model_copy(update={"enabled": True}), "retrieval": retrieval})
    with Engine(config) as engine:
        with pytest.raises(RetrievalConfigError):
            engine.create_question_set("hr", questions=[Question(id="one", text="question")], options=QueryOptions(agent="task_specific", top_k=1))
        assert engine._driver is None


import json
from types import SimpleNamespace
import pytest
from graphen_sdk import Question
from graphen_sdk.retrieval.models import RetrievalResult, RetrievedChunk


class Verifier:
    def __init__(self, verdict="equivalent", reply=None):
        self.calls = 0
        self.reply = reply if reply is not None else {"verdict": verdict, "reason": "Compared the factual content."}

    def invoke(self, messages):
        self.calls += 1
        if isinstance(self.reply, Exception):
            raise self.reply
        return SimpleNamespace(content=json.dumps(self.reply))


def result(answer="10 days", version="v1", ids=("one",), status="ok"):
    return RetrievalResult(
        status=status, question="Leave days?", tool="graph", agent="none", output="answer", answer=answer,
        chunks=[RetrievedChunk(chunk_id=id, text=f"Evidence {id}", rank=i+1, sources=[{
            "occurrence_id": f"policy/{version}/{id}", "document_id": "policy", "version": version, "input_index": i, "source": {},
        }]) for i, id in enumerate(ids)] if status == "ok" else [], corpus_revision=1,
    )


def compare(before, after, llm=None):
    from graphen_sdk.impact.compare import compare_results
    return compare_results(Question(id="leave", text="Leave days?"), before, after, llm=llm)


def test_same_answer_new_source_is_evidence_change():
    verifier = Verifier()
    impact = compare(result(), result(version="v2"), verifier)
    assert impact.evidence_changed is True
    assert impact.answer_text_changed is False
    assert impact.semantic_change == "equivalent"
    assert verifier.calls == 0


def test_rank_only_change_is_not_source_replacement():
    before = result(ids=("one", "two"))
    after = before.model_copy(update={"chunks": list(reversed(before.chunks))})
    impact = compare(before, after)
    assert impact.evidence_changed is False
    assert impact.ranking_changed is True


def test_paraphrase_is_text_change_but_semantically_equivalent():
    impact = compare(result(), result(answer="Ten days"), Verifier())
    assert impact.answer_text_changed is True
    assert impact.semantic_change == "equivalent"
    assert impact.execution_status == "ok"


def test_citation_formatting_is_text_change_without_semantic_proof():
    verifier = Verifier("equivalent")
    impact = compare(result(answer="10 days [one]"), result(answer="10 days [two]"), verifier)
    assert impact.answer_text_changed is True
    assert impact.semantic_change == "equivalent"
    assert verifier.calls == 1


@pytest.mark.parametrize("reply", [{"verdict": "probably", "reason": "not sure"}, {"verdict": "changed"}, RuntimeError("provider unavailable")])
def test_invalid_verifier_output_is_uncertain(reply):
    impact = compare(result(), result(answer="15 days"), Verifier(reply=reply))
    assert impact.semantic_change == "uncertain"
    assert impact.execution_status == "error"
    assert impact.comparison_error


@pytest.mark.parametrize("before,after", [("no_evidence", "ok"), ("ok", "no_evidence"), ("no_evidence", "no_evidence")])
def test_availability_transitions_do_not_claim_semantic_proof(before, after):
    verifier = Verifier("changed")
    impact = compare(result(status=before), result(status=after), verifier)
    assert impact.availability_transition == f"{before}->{after}"
    assert impact.semantic_change == "not_evaluated"
    assert verifier.calls == 0


def test_numeric_change_and_valid_uncertainty_are_separate():
    changed = compare(result(), result(answer="15 days"), Verifier("changed"))
    uncertain = compare(result(), result(answer="It depends"), Verifier("uncertain"))
    assert changed.semantic_change == "changed"
    assert uncertain.semantic_change == "uncertain"
    assert uncertain.execution_status == "ok"


def test_summary_keeps_errors_and_uncertainty_out_of_unaffected():
    from graphen_sdk.impact.compare import summarize_items
    items = [compare(result(), result()), compare(result(), result(answer="15 days"), Verifier("changed")), compare(result(), result(answer="depends"), Verifier("uncertain")), compare(result(), result(answer="oops"), Verifier(reply={}))]
    counts = summarize_items(items)
    assert (counts["total"], counts["unaffected"], counts["affected"], counts["uncertain"], counts["errors"]) == (4, 1, 1, 1, 1)

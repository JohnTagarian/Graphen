"""Test-only demo adapter for Sprint 4 evidence: deterministic rule-based extraction of the
Meridian Quay sample corpus. No model or provider calls; answers come from the test FixtureModel.
Not used by Studio in production."""
import re
from graphen_sdk.ingestion.models import ExtractionDocument
from integration.test_studio_version_lifecycle import ModelDoubleAdapter

DOC = re.compile(r'\bMQL-[A-Z]{3}-\d{3}\b')
SITE = re.compile(r'\b(?:LKB-CH|LCB-XD|CNX-SD)\b')
VEHICLE = re.compile(r'\bRF-\d{1,3}\b')
ROOM = re.compile(r'\bCR-[A-Z]\d\b')
TRIP = re.compile(r'\bMQ-TRP-\d\d-\d\d-\d{4}\b')
ORG = re.compile(r'\b(?:[A-Z][a-z]+ ){1,3}(?:Co\., Ltd\.|Cooperative|Services)')
ROLE_WORDS = ('Manager', 'Controller', 'Director', 'Officer', 'Lead', 'Supervisor', 'Head', 'Coordinator', 'Planner', 'Engineer', 'Analyst', 'Specialist')
PERSON_ROLE = re.compile(r'\b((?:Dr\. )?[A-Z][a-z]+ [A-Z][a-z]+)(?:, | \()([A-Z][A-Za-z]*(?: (?:of|and|[A-Z][A-Za-z]*))*)')
DRIVER = re.compile(r'\bdriver ([A-Z][a-z]+ [A-Z][a-z]+)')
SUBJECT = re.compile(r'(?:Document ID|Ref|Agreement No\.|Report No\.)\s*:?\s*(MQL-[A-Z]{3}-\d{3})')
HEADER = {
    'Owner': 'OWNED_BY', 'Register owner': 'OWNED_BY', 'Approved by': 'APPROVED_BY', 'Reviewed by': 'REVIEWED_BY',
    'Account owner': 'ACCOUNT_OWNER', 'Operations lead': 'OPERATIONS_LEAD', 'Chair': 'CHAIRED_BY', 'Present': 'ATTENDED_BY',
    'Online': 'ATTENDED_BY', 'From': 'AUTHORED_BY', 'To': 'ADDRESSED_TO', 'Cc': 'COPIED_TO', 'Customer': 'HAS_CUSTOMER',
    'Parent agreement': 'PART_OF', 'Applies to': 'APPLIES_TO', 'Between': 'PARTY', 'And': 'PARTY', 'Signed': 'SIGNED_BY',
    'Opened': 'OPENED_BY', 'Vendor': 'HAS_VENDOR', 'Supersedes': 'SUPERSEDES', 'Replaces': 'SUPERSEDES',
}
HEADER_LINE = re.compile(r'^(' + '|'.join(sorted(map(re.escape, HEADER), key=len, reverse=True)) + r'):\s*(.+)$')


def _people(line):
    found = []
    for match in PERSON_ROLE.finditer(line):
        role = match.group(2).strip()
        if any(word in role for word in ROLE_WORDS):
            found.append((match.group(1), role.removesuffix(' and').strip()))
    return found


def _entities(line):
    """Entities in one line, in order of appearance, as (name, type, quote)."""
    hits = []
    for pattern, kind in ((DOC, 'Document'), (SITE, 'Site'), (VEHICLE, 'Vehicle'), (ROOM, 'Cold room'), (TRIP, 'Trip'), (ORG, 'Organization')):
        for match in pattern.finditer(line):
            name = match.group(0)
            hits.append((match.start(), re.sub(r'(?: Co\.)?(?:, Ltd\.)?$', '', name).strip() if kind == 'Organization' else name, kind, name))
    for match in DRIVER.finditer(line):
        hits.append((match.start(1), match.group(1), 'Person', match.group(1)))
    for name, _role in _people(line):
        hits.append((line.index(name), name, 'Person', name))
    seen, result = set(), []
    for _, name, kind, quote in sorted(hits):
        if (name, kind) not in seen:
            seen.add((name, kind)); result.append((name, kind, quote))
    return result


def _relation(line):
    text = line.lower()
    for words, relation in ((('excursion',), 'INVOLVED_IN_EXCURSION'), ((' to ',), 'ROUTE'), (('assigned', 'serves', 'serving'), 'SERVES'),
                            (('under', 'set in', 'per ', 'as required'), 'GOVERNED_BY'), (('repair', 'service visit', 'maintenance'), 'MAINTAINED_BY')):
        if any(word in text for word in words):
            return relation
    return 'RELATED_TO'


class MeridianExtractor:
    def extract(self, text):
        entities, assertions, ids = [], [], {}

        def entity(name, kind, quote):
            key = (name, kind)
            if key not in ids:
                ids[key] = f'e{len(ids)}'
                entities.append({'id': ids[key], 'name': name, 'type': kind, 'evidence_quote': quote})
            return ids[key]

        def relate(head, relation, tail, quote):
            if head != tail and not any(a['head_id'] == head and a['relation'] == relation and a['tail_id'] == tail for a in assertions):
                assertions.append({'head_id': head, 'relation': relation, 'tail_id': tail, 'evidence_quote': quote})

        subject_match = SUBJECT.search(text)
        subject = entity(subject_match.group(1), 'Document', subject_match.group(1)) if subject_match else None
        for raw in text.splitlines():
            line = raw.strip()
            if not line:
                continue
            for name, role in _people(line):
                relate(entity(name, 'Person', name), 'HAS_ROLE', entity(role, 'Role', role), line)
            found = [(entity(name, kind, quote), kind) for name, kind, quote in _entities(line)]
            header = HEADER_LINE.match(line)
            if header and subject:
                for node, _kind in found:
                    relate(subject, HEADER[header.group(1)], node, line)
                continue
            others = [node for node, kind in found if node != subject]
            if subject:
                for node, kind in found:
                    if kind == 'Document' and node != subject:
                        relate(subject, 'REFERENCES', node, line)
            if len(others) >= 2:
                relate(others[0], _relation(line), others[1], line)
        return ExtractionDocument.model_validate({'entities': entities, 'assertions': assertions})


class MeridianDemoAdapter(ModelDoubleAdapter):
    extractor_type = MeridianExtractor

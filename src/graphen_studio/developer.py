"""Host SDK handoff. Config and generated database credential are separate exports."""
from io import BytesIO
import zipfile
import yaml
from .configuration import ConfigurationService
from .models import StudioError


class DeveloperService:
    def __init__(self,store):self.store=store

    def export_config(self,generation,host_bolt_port,snapshot_id):
        if type(host_bolt_port)is not int or not 1<=host_bolt_port<=65535:
            raise StudioError('INVALID_PORT','Published Bolt port must be 1..65535',422)
        from pydantic import TypeAdapter
        from graphen_sdk.versioning.models import Identifier
        snapshot_id=TypeAdapter(Identifier).validate_python(snapshot_id)
        config=ConfigurationService(self.store).load(generation)
        raw=config.model_dump(mode='json')
        raw['database']['uri']=f'bolt://127.0.0.1:{host_bolt_port}'
        raw['secrets_file']='graphen.env'
        example='''"""Query the exact exported snapshot; Studio Compose owns the database lifecycle."""
from pathlib import Path
from graphen_sdk import Engine

SNAPSHOT_ID = '''+repr(snapshot_id)+'''


def query(question, *, tool="graph", output="chunks"):
    with Engine.from_config(Path(__file__).with_name("graphen.yaml")) as engine:
        return engine.query(question, tool=tool, agent="none", output=output,
                            top_k=5, snapshot_id=SNAPSHOT_ID)


if __name__ == "__main__":
    import argparse
    parser = argparse.ArgumentParser()
    parser.add_argument("question")
    parser.add_argument("--tool", choices=["graph", "vector"], default="graph")
    parser.add_argument("--output", choices=["chunks", "answer"], default="chunks")
    args = parser.parse_args()
    print(query(args.question, tool=args.tool, output=args.output).model_dump_json(indent=2))
'''
        note='''# Use the same corpus from Python

1. Install your team's Graphen SDK release wheel with the ingestion extra in your existing Python environment. This alpha is not claimed published to PyPI.
2. Download the database credential separately from Studio and save it as `graphen.env` beside `graphen.yaml`.
3. For answer generation, add your own `LLM_API_KEY=...` to that local file. No LLM key is exported.
4. Run `python query_example.py "Your question"`. Chunks-only is the default; choose `--output answer` explicitly for provider requests.

Keep Studio Compose running. It owns the containers and volumes; use Engine for SDK access. The configuration points to the published loopback Bolt port, not the container hostname. The example pins the selected snapshot, so changing current does not rewrite its scope. Local embedding weights may need to be downloaded by the host SDK independently of the Docker model cache.
'''
        output=BytesIO()
        with zipfile.ZipFile(output,'w',compression=zipfile.ZIP_DEFLATED) as archive:
            archive.writestr('graphen.yaml',yaml.safe_dump(raw,allow_unicode=True))
            archive.writestr('query_example.py',example)
            archive.writestr('README.md',note)
        return output.getvalue()

    def export_database_secret(self):
        return b'NEO4J_PASSWORD='+self.store.files.read('private/database-password').strip()+b'\n'

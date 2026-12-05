"""Test-only entrypoint, never packaged or reachable as an HTTP test switch."""
import os
from pathlib import Path
from graphen_studio.api.app import create_app
from test_worker import fake_adapter

if __name__=='__main__':
    import uvicorn
    app=create_app(Path(os.environ['GRAPHEN_STUDIO_ROOT']),adapter_factory=fake_adapter)
    uvicorn.run(app,host='127.0.0.1',port=18301,access_log=False)

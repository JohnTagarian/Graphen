"""Studio uses the public SDK boundary; no Cypher outside the SDK."""
from graphen_sdk import Engine
from graphen_sdk.ingestion.embedding import SentenceTransformerEmbedder
from .models import StudioError


class SDKAdapter:
    def __init__(self,config):
        self.config=config
        self.engine=Engine(config)

    def validate_embedding(self):
        vectors=SentenceTransformerEmbedder(self.config.embedding).embed(['Embedding capability check.'])
        if len(vectors)!=1 or len(vectors[0])!=self.config.embedding.dimension:
            raise StudioError('EMBEDDING_MISMATCH','Loaded model dimension differs from settings',409)

    def provider_test(self):
        from langchain_openai import ChatOpenAI
        config=self.config
        if config.llm is None: raise StudioError('PROVIDER_NOT_CONFIGURED','Configure a provider before testing',409)
        client=ChatOpenAI(model=config.llm.model,api_key=config.llm_api_key(),base_url=config.llm.base_url,
                          temperature=0,max_tokens=8,max_retries=0,timeout=30)
        client.invoke([('human','Reply with OK.')])

    def setup(self):
        self.engine.setup()
        return dict(database='ready',plugins='ready',indexes='ready')

    def close(self): self.engine.close()


def default_adapter(config): return SDKAdapter(config)

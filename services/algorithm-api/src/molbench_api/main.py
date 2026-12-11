from fastapi import FastAPI, Request
from fastapi.responses import HTMLResponse, JSONResponse
from .molecule_adapter import MoleculeConversionError
from fastapi.middleware.cors import CORSMiddleware
from starlette.types import ASGIApp

from .get_router import get_router

from .endpoints.primer_design import router as primer_design_router
from .endpoints.primer_bindings import router as primer_bindings_router
from .endpoints.annotation import router as annotation_router
from .endpoints.dna_ends import router as dna_ends_router
from .endpoints.external_import import router as import_router
from .endpoints.other import router as other_router
from .endpoints.assembly import router as assembly_router
from .endpoints.no_assembly import router as no_assembly_router
from .endpoints.no_input import router as no_input_router
from .app_settings import settings
from .process_workers import request_workers

from .observability.middleware import RequestContextMiddleware, register_error_handlers

# =====================================================


def create_fastapi_app() -> FastAPI:
    app = FastAPI(lifespan=request_workers)
    register_error_handlers(app)

    @app.exception_handler(MoleculeConversionError)
    async def molecule_conversion_error(request, error):
        return JSONResponse(
            status_code=422,
            content={
                "detail": {
                    "code": error.code,
                    "message": str(error),
                    **({"params": error.params} if error.params is not None else {}),
                }
            },
        )

    router = get_router()

    @router.get('/')
    async def greeting(request: Request):
        html_content = """
            <html>
                <head>
                    <title>Welcome to MolBench API</title>
                </head>
                <body>
                    <h1>Welcome to MolBench API</h1>
                    <p>You can access the endpoints documentation <a href="./docs">here</a></p>
                </body>
            </html>
            """
        return HTMLResponse(content=html_content, status_code=200)

    app.include_router(import_router, tags=['External Import'])
    app.include_router(assembly_router, tags=['Assembly'])
    app.include_router(no_assembly_router, tags=['No Assembly'])
    app.include_router(other_router, tags=['Other'])
    app.include_router(no_input_router, tags=['No Input'])
    app.include_router(primer_design_router, tags=['Primer Design'])
    app.include_router(primer_bindings_router, tags=['Primer Binding'])
    app.include_router(dna_ends_router, tags=['DNA Ends'])
    app.include_router(annotation_router, tags=['Annotation'])

    app.include_router(router, tags=['General'])

    return app


def wrap_with_cors(app: ASGIApp) -> ASGIApp:
    # Middleware is added at the outer ASGI layer so uncaught server errors still carry CORS headers.
    return CORSMiddleware(
        app,
        allow_origins=settings.algorithm_api.allowed_origins,
        allow_credentials=True,
        allow_methods=['*'],
        allow_headers=['*'],
        expose_headers=['x-warning', 'x-warning-details', 'x-request-id'],
    )


fastapi_app = create_fastapi_app()
app = RequestContextMiddleware(wrap_with_cors(fastapi_app))

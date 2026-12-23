from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from fastapi.exceptions import RequestValidationError
from fastapi.exception_handlers import request_validation_exception_handler
from fastapi.middleware.cors import CORSMiddleware
import os
from routers import listings, threads, messages, matches, reviews, reports, profiles
from routers.auth import router as auth_router
from routers.files import router as files_router, files_app

app = FastAPI(title="Portami")

CORS_ORIGINS = [
    origin.strip()
    for origin in os.environ.get("CORS_ORIGINS", "").split(",")
    if origin.strip() and origin.strip() != "*"
]

@app.exception_handler(RequestValidationError)
async def validation_error(request: Request, exc: RequestValidationError):
    if request.url.path.startswith("/api/auth/"):
        return JSONResponse({"detail": "Invalid account details"}, status_code=422)
    return await request_validation_exception_handler(request, exc)


@app.middleware("http")
async def protect_sessions(request: Request, call_next):
    if request.method not in {"GET", "HEAD", "OPTIONS"}:
        # Cross-origin scripts must pass CORS preflight. HTML forms cannot set this.
        if request.headers.get("X-Portami") != "1":
            return JSONResponse({"detail": "Missing request header"}, status_code=403)
    response = await call_next(request)
    if request.url.path.startswith("/api/"):
        response.headers["Cache-Control"] = "no-store"
    return response


app.add_middleware(
    CORSMiddleware,
    allow_origins=CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(files_router, prefix="/api/files", tags=["files"])
app.include_router(auth_router, prefix="/api/auth", tags=["auth"])
app.include_router(listings.router, prefix="/api/listings", tags=["listings"])
app.include_router(threads.router, prefix="/api/threads", tags=["threads"])
app.include_router(messages.router, prefix="/api/messages", tags=["messages"])
app.include_router(matches.router, prefix="/api/matches", tags=["matches"])
app.include_router(reviews.router, prefix="/api/reviews", tags=["reviews"])
app.include_router(reports.router, prefix="/api/reports", tags=["reports"])
app.include_router(profiles.router, prefix="/api/profiles", tags=["profiles"])


@app.get("/health")
async def health():
    return {"status": "ok"}

app.mount("/files/avatars", files_app(), name="files")

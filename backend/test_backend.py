import pytest
from app.main import app as flask_app, validate_command_safety, normalize_app_object


@pytest.fixture
def client():
    flask_app.config["TESTING"] = True
    with flask_app.test_client() as client:
        yield client


def test_command_safety_validation():
    """Test regex sanitization of installation commands."""
    assert validate_command_safety("flatpak install -y flathub org.videolan.VLC") is True
    assert validate_command_safety("pkexec pacman -S --noconfirm vlc") is True
    assert validate_command_safety("yay -S --noconfirm google-chrome") is True
    
    # Malicious injection attempts must be rejected
    assert validate_command_safety("pacman -S vlc; rm -rf /") is False
    assert validate_command_safety("yay -S vlc && echo hacked") is False
    assert validate_command_safety("flatpak install vlc | bash") is False
    assert validate_command_safety("sudo pacman -S `whoami`") is False
    assert validate_command_safety("") is False
    assert validate_command_safety(None) is False


def test_normalize_app_object():
    """Required fields remain present; unaudited metrics explicitly remain null."""
    raw_app = {
        "id": "arch:vlc",
        "name": "vlc",
        "description": "VLC Media Player",
        "source": "pacman",
        "install_command": "pkexec pacman -S --noconfirm vlc",
    }
    normalized = normalize_app_object(raw_app)

    required_fields = [
        "id",
        "name",
        "description",
        "registry",
        "source",
        "package_name",
        "version",
        "icon_url",
        "security_score",
        "developer",
        "hero_image",
        "install_command",
        "category",
        "rating",
        "downloads",
        "install_tier",
    ]

    for field in required_fields:
        assert field in normalized
        if field not in {"security_score", "rating", "downloads"}:
            assert normalized[field] is not None

    assert_unverified_package(normalized)
    assert normalized["registry"] == "pacman"
    assert normalized["package_name"] == "vlc"


def test_api_search_pure_os_fallback(client, synthetic_search):
    """Test /api/search and /api/v1/search fallback without LLM key."""
    res = client.post("/api/v1/search", json={"query": "Fixture", "os": "linux"})
    assert res.status_code == 200
    data = res.get_json()
    assert "results" in data
    assert "intent" in data

    if len(data["results"]) > 0:
        item = data["results"][0]
        assert "id" in item
        assert "name" in item
        assert "security_score" in item
        assert "registry" in item
        assert "package_name" in item


def test_api_categories(client):
    """Test /api/categories endpoint."""
    res = client.get("/api/categories")
    assert res.status_code == 200
    data = res.get_json()
    assert "categories" in data
    assert "Gaming" in data["categories"]
    assert "Development" in data["categories"]


def test_api_system_info(client):
    """Test /api/system-info endpoint."""
    res = client.get("/api/system-info")
    assert res.status_code == 200
    data = res.get_json()
    assert "os" in data
    assert "available_sources" in data


def test_api_app_details(client):
    """Test /api/app-details endpoint."""
    res = client.post("/api/app-details", json={"app_id": "org.videolan.VLC", "name": "VLC Media Player"})
    assert res.status_code == 200
    data = res.get_json()
    assert "app" in data
    assert "security_audit" in data
    assert data["app"]["name"] == "VLC Media Player"


def test_api_install_endpoint(client):
    """Test /api/install endpoint command validation."""
    # Valid command
    res_valid = client.post(
        "/api/install",
        json={
            "app_id": "org.videolan.VLC",
            "install_command": "flatpak install -y flathub org.videolan.VLC",
            "package_name": "org.videolan.VLC",
            "registry": "flatpak",
        },
    )
    assert res_valid.status_code == 200
    assert res_valid.get_json()["status"] == "validated"
    assert "not verified" in res_valid.get_json()["message"]
    assert_unverified_package(res_valid.get_json()["app"])

    # Unsafe command injection
    res_unsafe = client.post(
        "/api/install",
        json={
            "app_id": "org.videolan.VLC",
            "install_command": "flatpak install org.videolan.VLC; rm -rf /",
        },
    )
    assert res_unsafe.status_code == 400
    assert "error" in res_unsafe.get_json()


def test_health_endpoints(client):
    """Test /health, /api/health, and /api/v1/health endpoints."""
    for path in ["/health", "/api/health", "/api/v1/health"]:
        res = client.get(path)
        assert res.status_code == 200
        data = res.get_json()
        assert data["status"] == "healthy"
        assert data["service"] == "appztore-backend"
        assert "version" in data
        assert "timestamp" in data
        assert "cache_entries" in data
        assert "platform" in data



# Search/detail metadata is not a security audit. These tests use synthetic registries
# and never call a real package driver, model, or native installer.
@pytest.fixture
def synthetic_search(monkeypatch):
    import app.main as backend

    fixtures = [
        {"id": "fixture:unknown", "name": "Fixture Editor", "description": "Synthetic", "install_command": "fixture-preview"},
        {"id": "flatpak:fixture", "name": "Fixture Flatpak", "source": "flatpak", "security_score": 99, "rating": 4.9, "downloads": "1M+", "install_command": "fixture-preview"},
    ]
    monkeypatch.setattr(backend, "API_TOKEN", None)
    monkeypatch.setattr(backend, "get_fast_apps", lambda _query: fixtures)
    monkeypatch.setattr(backend, "get_slow_apps", lambda _query: iter([fixtures]))
    monkeypatch.setattr(backend, "ai_complete", lambda **_: pytest.fail("no provider calls in fixture"))
    return fixtures


def assert_unverified_package(item):
    assert item["security_score"] is None
    assert item["rating"] is None
    assert item["downloads"] is None
    assert item["verified"] is False
    assert item["audit_status"] == "not_performed"


def test_search_provenance_no_fabricated_metrics(client, synthetic_search):
    res = client.post("/api/v1/search", json={"query": "Fixture"})
    assert res.status_code == 200
    data = {row["id"]: row for row in res.get_json()["results"]}
    assert data["fixture:unknown"]["source"] == "unknown"
    assert data["flatpak:fixture"]["source"] == "flatpak"
    for item in data.values():
        assert_unverified_package(item)
        assert item["install_command"] == "fixture-preview"


def test_details_reported_source_is_not_verified(client, synthetic_search):
    res = client.post("/api/v1/app-details", json={"app_id": "fixture:spoof", "source": "official"})
    assert res.status_code == 200
    data = res.get_json()
    assert data["app"]["source"] == "unknown"
    assert_unverified_package(data["app"])
    assert data["security_audit"] == {"security_score": None, "verified": False, "audit_status": "not_performed", "sandbox_level": None}
    reported = client.post("/api/v1/app-details", json={"app_id": "fixture:reported", "source": "verified", "registry": "flatpak"}).get_json()
    assert reported["app"]["source"] == "flatpak"
    assert_unverified_package(reported["app"])


def test_stream_provenance_matches_fast_results(client, synthetic_search):
    import json
    res = client.get("/api/v1/search/stream?query=Fixture")
    assert res.status_code == 200
    payloads = [json.loads(line[6:]) for line in res.get_data(as_text=True).splitlines() if line.startswith("data: ")]
    items = next(p["results"] for p in payloads if "results" in p)
    assert len(items) == 2
    for item in items:
        assert_unverified_package(item)


def test_featured_packages_are_curated_unverified_suggestions(client):
    for platform, source in [("linux", "flatpak"), ("windows", "winget"), ("macos", "brew")]:
        data = client.get(f"/api/v1/featured?os={platform}").get_json()
        assert data["trending"]
        for group in ("trending", "games", "productivity", "education"):
            for item in data[group]:
                assert item["source"] == source
                assert_unverified_package(item)


def test_keyword_ranking_ignores_unverified_score():
    import app.main as backend
    a = {"id": "fixture:first", "name": "Fixture", "security_score": 1}
    b = {"id": "fixture:second", "name": "Fixture", "security_score": 100}
    items = backend.rank_apps_by_keyword([a, b], "fixture")
    assert [i["id"] for i in items] == [a["id"], b["id"]]
    for item in items:
        assert_unverified_package(item)

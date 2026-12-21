import sys
import os

# Add root directory to python path so backend package can be imported seamlessly
root_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if root_dir not in sys.path:
    sys.path.insert(0, root_dir)

from backend.app.main import app

from backend.app.payoff_api import router as payoff_router
from backend.app.spot_snapshots import router as spot_router
app.include_router(payoff_router)
app.include_router(spot_router)

# Vercel ASGI handler
handler = app

from backend.app.listings import router as listings_router
app.include_router(listings_router)

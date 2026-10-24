"""
Root launcher for Elder Health Risk & Care Requirement Assessment Platform
"""
import os
import sys

if __name__ == "__main__":
    from backend.app import app
    port = int(os.environ.get("PORT", 5000))
    print("\n" + "="*70)
    print(f" ELDER HEALTH RISK & CARE REQUIREMENT PLATFORM")
    print(f" Web UI & API active at: http://localhost:{port}")
    print("="*70 + "\n")
    app.run(host="0.0.0.0", port=port, debug=False)

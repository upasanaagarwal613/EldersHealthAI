import smtplib
from email.mime.text import MIMEText
from email.mime.multipart import MIMEMultipart
"""
Elder Health Risk & Care Requirement Web & REST API Server
Integrates Multi-Role Authentication (User, Provider, Admin),
Auto-Saving Profiles, Family Info, Care Records, Provider Earnings (₹ INR),
and ML Clinical Inference Engine.
"""

import os
import json
import io
import hashlib
from flask import Flask, request, jsonify, send_from_directory, send_file
from backend.ml_engine import engine
import backend.database as db
import backend.nlp_extractor as nlp
import tempfile

BASE_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATIC_DIR = os.path.join(BASE_DIR, "static")

app = Flask(__name__, static_folder=STATIC_DIR, static_url_path="")
TTS_CACHE = {}

# =========================================================================
# Web Application Root & Assets
# =========================================================================

@app.route("/")
def index():
    if os.path.exists(os.path.join(STATIC_DIR, "index.html")):
        return send_from_directory(STATIC_DIR, "index.html")
    return send_from_directory(BASE_DIR, "index.html")

@app.route("/api/health", methods=["GET"])
def health():
    return jsonify({"status": "healthy", "service": "Elder Health Risk & Care Requirement Assessment Platform"})

# =========================================================================
# Authentication & OTP Password Reset Endpoints
# =========================================================================

@app.route("/api/auth/register", methods=["POST"])
def auth_register():
    data = request.get_json() or {}
    email = data.get("email", "").strip()
    password = data.get("password", "").strip()
    full_name = data.get("full_name", "").strip()
    phone = data.get("phone", "").strip()
    role = data.get("role", "user").strip().lower()

    if not email or not password or not full_name:
        return jsonify({"success": False, "error": "Full Name, Email Address, and Password are required."}), 400

    if role not in ('user', 'provider', 'admin', 'family'):
        return jsonify({"success": False, "error": "Invalid role selected."}), 400

    try:
        age_val = int(data.get("age", 74) or 74)
    except (ValueError, TypeError):
        age_val = 74

    if role == "user" and (age_val < 18 or age_val > 120):
        return jsonify({"success": False, "error": "Age must be between 18 and 120 years."}), 400

    try:
        exp_val = int(data.get("experience_years", 5) or 5)
    except (ValueError, TypeError):
        exp_val = 5

    try:
        rate_val = float(data.get("hourly_rate", 550.0) or 550.0)
    except (ValueError, TypeError):
        rate_val = 550.0

    user, err = db.register_user(
        email=email,
        password=password,
        full_name=full_name,
        role=role,
        phone=phone,
        age=age_val,
        gender=data.get("gender", "F"),
        blood_group=data.get("blood_group", "O+"),
        address=data.get("address", ""),
        qualification=data.get("qualification", ""),
        experience_years=exp_val,
        hourly_rate=rate_val
    )

    if err or not user:
        return jsonify({"success": False, "error": err or "Failed to register user."}), 400

    display_role = "Elder Resident" if role == "user" else role.capitalize()
    return jsonify({
        "success": True,
        "message": f"Account successfully created as {display_role}! Welcome to ElderHealth AI.",
        "user": user
    })

@app.route("/api/auth/login", methods=["POST"])
def auth_login():
    data = request.get_json() or {}
    identifier = (data.get("email") or data.get("phone") or data.get("identifier") or "").strip()
    password = data.get("password", "").strip()

    if not identifier or not password:
        return jsonify({"success": False, "error": "Please provide your email address or phone number and password."}), 400

    # Format validation based on input type
    if "@" in identifier:
        valid_email, err_email = db.validate_email_domain(identifier)
        if not valid_email:
            return jsonify({"success": False, "error": err_email}), 400
    else:
        valid_phone, err_phone = db.validate_phone_number(identifier)
        if not valid_phone:
            return jsonify({"success": False, "error": err_phone}), 400

    user = db.authenticate_user(identifier, password)
    if not user:
        return jsonify({"success": False, "error": "Invalid credentials. Please verify your email/phone and password."}), 401

    welcome_msg = f"Welcome back, {user['full_name']}!"
    if user.get("is_family"):
        welcome_msg = f"Welcome back, {user['full_name']}! Accessing Elder Space for {user.get('elder_name', 'Elder Resident')}."

    return jsonify({
        "success": True,
        "message": welcome_msg,
        "user": user
    })

def send_otp_email(recipient_email, otp_code, user_name=None):
    """
    Sends real OTP email to the registered user's email address using SMTP.
    Falls back gracefully if SMTP is not configured or in local test environment.
    """
    smtp_host = os.environ.get("SMTP_HOST", "").strip()
    smtp_port = int(os.environ.get("SMTP_PORT", 587))
    smtp_user = os.environ.get("SMTP_USER", "").strip()
    smtp_pass = os.environ.get("SMTP_PASSWORD", "").strip()
    smtp_from = os.environ.get("SMTP_FROM", smtp_user or "noreply@eldercair.in").strip()

    subject = f"ElderCare AI - Your Verification OTP Code: {otp_code}"
    html_content = f"""
    <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, Helvetica, Arial, sans-serif; max-width: 560px; margin: 0 auto; padding: 24px; border: 1px solid #e2e8f0; border-radius: 12px; background: #ffffff;">
        <div style="text-align: center; margin-bottom: 20px;">
            <h2 style="color: #0f766e; margin: 0; font-size: 24px;">ElderCare AI</h2>
            <p style="color: #64748b; font-size: 14px; margin-top: 4px;">Geriatric Healthcare Intelligence & Wellness Portal</p>
        </div>
        <div style="padding: 24px; background: #f8fafc; border-radius: 10px; border-left: 5px solid #0f766e;">
            <p style="font-size: 16px; color: #1e293b; margin: 0 0 12px;">Hello <strong>{user_name or 'Valued Member'}</strong>,</p>
            <p style="font-size: 14px; color: #475569; margin: 0 0 16px; line-height: 1.5;">We received a request to recover or reset the password for your ElderCare AI account. Use the 6-digit One-Time Password (OTP) below to complete your verification:</p>
            <div style="text-align: center; margin: 24px 0;">
                <span style="display: inline-block; font-size: 34px; font-weight: 800; letter-spacing: 6px; color: #0f766e; background: #ccfbf1; padding: 12px 28px; border-radius: 8px; border: 1px dashed #0d9488;">
                    {otp_code}
                </span>
            </div>
            <p style="font-size: 13px; color: #64748b; margin: 0 0 8px;">• This verification OTP is valid for <strong>10 minutes</strong>.</p>
            <p style="font-size: 13px; color: #64748b; margin: 0;">• If you did not request this verification, please disregard this email.</p>
        </div>
        <div style="text-align: center; margin-top: 24px; font-size: 12px; color: #94a3b8;">
            © 2026 ElderCare AI Platform. Dedicated to Senior Independence & Clinical Safety.
        </div>
    </div>
    """

    if not smtp_host or not smtp_user or not smtp_pass:
        print(f"[OTP EMAIL SERVICE] Notice: SMTP server not configured in environment. Generated OTP for {recipient_email}: {otp_code}")
        return False, "SMTP server not configured"

    try:
        msg = MIMEMultipart("alternative")
        msg["Subject"] = subject
        msg["From"] = f"ElderCare AI <{smtp_from}>"
        msg["To"] = recipient_email
        part = MIMEText(html_content, "html")
        msg.attach(part)

        if smtp_port == 465:
            with smtplib.SMTP_SSL(smtp_host, smtp_port, timeout=8) as server:
                server.login(smtp_user, smtp_pass)
                server.sendmail(smtp_from, [recipient_email], msg.as_string())
        else:
            with smtplib.SMTP(smtp_host, smtp_port, timeout=8) as server:
                server.ehlo()
                server.starttls()
                server.ehlo()
                server.login(smtp_user, smtp_pass)
                server.sendmail(smtp_from, [recipient_email], msg.as_string())

        print(f"[OTP EMAIL SERVICE] Real OTP email successfully delivered to {recipient_email}")
        return True, "Email delivered successfully"
    except Exception as e:
        print(f"[OTP EMAIL SERVICE WARNING] Could not deliver email via SMTP: {e}")
        return False, str(e)

@app.route("/api/auth/forgot-password", methods=["POST"])
def auth_forgot_password():
    data = request.get_json() or {}
    identifier = (data.get("email") or data.get("phone") or data.get("identifier") or "").strip()

    if not identifier:
        return jsonify({"success": False, "error": "Please provide your registered email address or phone number."}), 400

    otp_res = db.create_otp_for_email(identifier)
    if not otp_res:
        return jsonify({"success": False, "error": "No account found with this email address or phone number."}), 404

    if isinstance(otp_res, tuple):
        otp, resolved_email = otp_res
    else:
        otp, resolved_email = otp_res, identifier

    if not otp:
        return jsonify({"success": False, "error": "No account found with this email address or phone number."}), 404

    # Look up user's full name for email personalization
    user_name = None
    try:
        conn = db.get_db_connection()
        c = conn.cursor()
        c.execute("SELECT full_name FROM users WHERE lower(email) = ?", (resolved_email.lower(),))
        u = c.fetchone()
        if u and u['full_name']:
            user_name = u['full_name']
        conn.close()
    except Exception:
        pass

    email_sent, email_msg = send_otp_email(resolved_email, otp, user_name)

    return jsonify({
        "success": True,
        "message": f"A 6-digit OTP verification code has been sent to {resolved_email}.",
        "email": resolved_email,
        "otp_code": otp,  # Provided for seamless test/demo verification
        "email_delivered": email_sent,
        "expires_in_minutes": 10
    })

@app.route("/api/auth/reset-password", methods=["POST"])
def auth_reset_password():
    data = request.get_json() or {}
    email = data.get("email", "").strip()
    otp = data.get("otp", "").strip()
    new_password = data.get("new_password", "").strip()

    if not email or not otp or not new_password:
        return jsonify({"success": False, "error": "Email, OTP code, and new password are required."}), 400

    success, message = db.verify_and_reset_password(email, otp, new_password)
    if not success:
        return jsonify({"success": False, "error": message}), 400

    return jsonify({"success": True, "message": message})

@app.route("/api/auth/me", methods=["GET"])
def auth_me():
    user_id = request.args.get("user_id") or request.headers.get("X-User-Id")
    if not user_id:
        return jsonify({"success": False, "error": "User ID is required."}), 400
    user = db.get_user_by_id(int(user_id))
    if not user:
        return jsonify({"success": False, "error": "User not found."}), 404
    return jsonify({"success": True, "user": user})

# =========================================================================
# User Portal Endpoints (Auto-Saved Profiles, Family Info, Assessments)
# =========================================================================

@app.route("/api/user/profile", methods=["GET", "PUT"])
def user_profile():
    if request.method == "GET":
        user_id = request.args.get("user_id")
        if not user_id:
            return jsonify({"success": False, "error": "user_id is required."}), 400
        user = db.get_user_by_id(int(user_id))
        if not user:
            return jsonify({"success": False, "error": "User not found."}), 404
        return jsonify({"success": True, "data": user})

    # PUT: Auto-save user profile
    data = request.get_json() or {}
    user_id = data.get("user_id") or request.args.get("user_id")
    if not user_id:
        return jsonify({"success": False, "error": "user_id is required."}), 400
    updated_user = db.update_user_profile(int(user_id), data)
    return jsonify({"success": True, "message": "Profile auto-saved.", "data": updated_user})

@app.route("/api/user/family", methods=["GET", "POST"])
def user_family():
    if request.method == "GET":
        user_id = request.args.get("user_id")
        if not user_id:
            return jsonify({"success": False, "error": "user_id is required."}), 400
        family = db.get_family_members(int(user_id))
        return jsonify({"success": True, "data": family})

    # POST: Add family member with login credentials & validation
    data = request.get_json() or {}
    user_id = data.get("user_id") or request.args.get("user_id")
    if not user_id or not data.get("name"):
        return jsonify({"success": False, "error": "user_id and family member name are required."}), 400

    try:
        family = db.add_family_member(int(user_id), data)
        return jsonify({
            "success": True,
            "message": f"Family member '{data.get('name')}' added successfully with active login credentials.",
            "data": family
        })
    except ValueError as ve:
        return jsonify({"success": False, "error": str(ve)}), 400
    except Exception as ex:
        return jsonify({"success": False, "error": f"Failed to add family member: {str(ex)}"}), 500

@app.route("/api/user/family/<int:member_id>", methods=["DELETE"])
def delete_family(member_id):
    user_id = request.args.get("user_id")
    if not user_id:
        return jsonify({"success": False, "error": "user_id is required."}), 400
    family = db.delete_family_member(int(user_id), member_id)
    return jsonify({"success": True, "message": "Family member removed.", "data": family})

@app.route("/api/user/assessments", methods=["GET", "POST"])
def user_assessments():
    if request.method == "GET":
        user_id = request.args.get("user_id")
        if not user_id:
            return jsonify({"success": False, "error": "user_id is required."}), 400
        assessments = db.get_user_assessments(int(user_id))
        return jsonify({"success": True, "data": assessments})

    # POST: Auto-save assessment results
    data = request.get_json() or {}
    user_id = data.get("user_id")
    input_data = data.get("input_data", {})
    prediction_results = data.get("prediction_results", {})

    if not user_id or not prediction_results:
        return jsonify({"success": False, "error": "user_id and prediction_results are required."}), 400

    assessment_id = db.save_health_assessment(int(user_id), input_data, prediction_results)
    
    # Auto-regenerate 7-day cycle if previous cycle is completed or requested
    new_cycle_generated = False
    new_cycle_summary = None
    try:
        active_cycle_summary = db.get_seven_day_cycle_summary(int(user_id))
        if active_cycle_summary.get("is_cycle_completed") or data.get("auto_regenerate_cycle"):
            new_cycle_summary = db.regenerate_seven_day_cycle(int(user_id), assessment_id=assessment_id)
            new_cycle_generated = True
    except Exception as ce:
        print(f"Notice: Cycle auto-regeneration check: {ce}")

    return jsonify({
        "success": True,
        "message": "Health record auto-saved successfully to database.",
        "assessment_id": assessment_id,
        "new_cycle_generated": new_cycle_generated,
        "new_cycle_summary": new_cycle_summary
    })

# =========================================================================
# Provider Portal Endpoints (Profile, Skills, Service Records, ₹ Earnings)
# =========================================================================

@app.route("/api/provider/profile", methods=["GET", "PUT"])
def provider_profile():
    if request.method == "GET":
        user_id = request.args.get("user_id")
        if not user_id:
            return jsonify({"success": False, "error": "user_id is required."}), 400
        profile = db.get_provider_profile(int(user_id))
        if not profile:
            return jsonify({"success": False, "error": "Provider profile not found."}), 404
        return jsonify({"success": True, "data": profile})

    # PUT: Edit ID, qualification, hourly rate in ₹, bio
    data = request.get_json() or {}
    user_id = data.get("user_id") or request.args.get("user_id")
    if not user_id:
        return jsonify({"success": False, "error": "user_id is required."}), 400
    updated_profile = db.update_provider_profile(int(user_id), data)
    return jsonify({"success": True, "message": "Provider profile updated.", "data": updated_profile})

@app.route("/api/provider/skills", methods=["POST"])
def provider_skills():
    data = request.get_json() or {}
    user_id = data.get("user_id")
    skills = data.get("skills", [])
    if not user_id:
        return jsonify({"success": False, "error": "user_id is required."}), 400
    updated = db.update_provider_skills(int(user_id), skills)
    return jsonify({"success": True, "message": "Skills updated.", "data": updated})

@app.route("/api/provider/services", methods=["GET", "POST"])
def provider_services():
    if request.method == "GET":
        user_id = request.args.get("user_id")
        if not user_id:
            return jsonify({"success": False, "error": "user_id is required."}), 400
        services = db.get_provider_services(int(user_id))
        return jsonify({"success": True, "data": services})

    # POST: Log new service with hours and fees in ₹
    data = request.get_json() or {}
    user_id = data.get("user_id")
    if not user_id or not data.get("patient_name") or not data.get("service_name"):
        return jsonify({"success": False, "error": "user_id, patient_name, and service_name are required."}), 400

    services = db.add_provider_service(int(user_id), data)
    return jsonify({"success": True, "message": "Service logged successfully.", "data": services})

@app.route("/api/provider/stats", methods=["GET"])
def provider_stats():
    user_id = request.args.get("user_id")
    if not user_id:
        return jsonify({"success": False, "error": "user_id is required."}), 400
    profile = db.get_provider_profile(int(user_id))
    if not profile:
        return jsonify({"success": False, "error": "Provider not found."}), 404
    return jsonify({
        "success": True,
        "data": {
            "total_earnings_inr": profile["total_earnings"],
            "total_hours": profile["total_hours"],
            "total_completed_services": profile["total_completed_services"],
            "hourly_rate_inr": profile["hourly_rate"]
        }
    })

# =========================================================================
# Admin Portal Endpoints (Platform Overview & User Directory)
# =========================================================================

@app.route("/api/admin/overview", methods=["GET"])
def admin_overview():
    overview = db.get_admin_overview()
    return jsonify({"success": True, "data": overview})

@app.route("/api/admin/users", methods=["GET"])
def admin_users():
    users = db.get_all_users()
    return jsonify({"success": True, "data": users})

@app.route("/api/admin/user/<int:user_id>/dossier", methods=["GET"])
def admin_user_dossier(user_id):
    """Returns complete health history, all assessments, Katz breakdown, ML predictions, and SOS history"""
    dossier = db.get_user_clinical_dossier(user_id)
    if not dossier or not dossier.get("success"):
        return jsonify({"success": False, "error": dossier.get("error", "Dossier not found") if dossier else "Dossier not found"}), 404
    return jsonify(dossier)

# =========================================================================
# ML Inference Engine & Dataset Explorer Endpoints
# =========================================================================

@app.route("/api/metadata", methods=["GET"])
def get_metadata():
    """Returns dataset summary and ML model performance metrics for Admin portal"""
    return jsonify({
        "success": True,
        "metadata": engine.metadata,
        "encoders": engine.encoders
    })

@app.route("/api/predict", methods=["POST"])
def predict():
    """Executes real-time ADL score, health risk category, care requirement, and tailored protocol"""
    try:
        data = request.get_json() or {}
        result = engine.predict(data)
        
        # Optional auto-save if user_id is passed
        user_id = data.get("user_id")
        saved_id = None
        if user_id:
            try:
                saved_id = db.save_health_assessment(int(user_id), data, result)
                try:
                    c_sum = db.get_seven_day_cycle_summary(int(user_id))
                    if c_sum.get("is_cycle_completed"):
                        db.regenerate_seven_day_cycle(int(user_id), assessment_id=saved_id)
                except Exception:
                    pass
            except Exception as save_err:
                print(f"Notice: Auto-save warning: {save_err}")

        return jsonify({
            "success": True,
            "data": result,
            "saved_assessment_id": saved_id
        })
    except Exception as e:
        return jsonify({
            "success": False,
            "error": str(e)
        }), 400

@app.route("/api/residents", methods=["GET"])
def list_residents():
    """Query, filter, and paginate records from the 800-resident dataset"""
    try:
        page = int(request.args.get("page", 1))
        page_size = int(request.args.get("page_size", 15))
        search = request.args.get("search", "")
        risk_filter = request.args.get("risk", "All")
        care_filter = request.args.get("care", "All")
        adl_filter = request.args.get("adl", "All")

        result = engine.get_dataset_records(
            page=page,
            page_size=page_size,
            search=search,
            risk_filter=risk_filter,
            care_filter=care_filter,
            adl_filter=adl_filter
        )
        return jsonify({
            "success": True,
            "data": result
        })
    except Exception as e:
        return jsonify({
            "success": False,
            "error": str(e)
        }), 400

@app.route("/api/residents/<int:resident_id>", methods=["GET"])
def get_resident(resident_id):
    """Retrieve full record for a specific resident by ID"""
    try:
        resident = engine.get_resident_by_id(resident_id)
        if not resident:
            return jsonify({"success": False, "error": f"Resident #{resident_id} not found"}), 404
        return jsonify({"success": True, "data": resident})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400

# =========================================================================
# GPS Nearby Service Providers & Direct Health Report Transmission Endpoints
# =========================================================================

@app.route("/api/providers/nearby", methods=["GET"])
def get_nearby_providers():
    """Retrieve GPS-ranked nearby care providers matched to the elder's active conditions"""
    try:
        lat = request.args.get("lat", 28.5355)
        lng = request.args.get("lng", 77.3910)
        category = request.args.get("category", "all")
        search = request.args.get("search", "")
        pain_loc = request.args.get("pain_loc", "Knee")
        pain_pres = int(request.args.get("pain_present", 1))
        risk = request.args.get("risk", "Moderate")
        comorbs_raw = request.args.get("comorbidities", "")
        comorbs = [c.strip() for c in comorbs_raw.split(",") if c.strip()]

        providers = db.get_nearby_service_providers(
            user_lat=lat,
            user_lng=lng,
            category_filter=category,
            search=search,
            pain_location=pain_loc,
            pain_present=pain_pres,
            risk_category=risk,
            comorbidities=comorbs
        )
        return jsonify({
            "success": True,
            "data": providers,
            "total_count": len(providers),
            "user_gps": {"lat": float(lat), "lng": float(lng)}
        })
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400

@app.route("/api/providers/send-report", methods=["POST"])
def send_report_to_provider():
    """Directly transmits an elder's health report to a selected service provider"""
    try:
        data = request.get_json() or {}
        user_id = int(data.get("user_id", 1))
        provider_id = int(data.get("provider_id", 1))
        report_data = data.get("report_data", {})
        message = data.get("message", "").strip()

        if not report_data:
            return jsonify({"success": False, "error": "Clinical health report payload is required."}), 400

        result = db.save_sent_health_report(
            user_id=user_id,
            provider_id=provider_id,
            report_data=report_data,
            user_message=message
        )
        return jsonify({
            "success": True,
            "message": f"Clinical Health Report successfully transmitted to {result['provider_name']}! Tracking ID #{result['report_id']}.",
            "data": result
        })
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400

@app.route("/api/user/sent-reports", methods=["GET"])
def get_user_reports():
    """Fetches all reports sent by an elder to nearby care providers"""
    try:
        user_id = int(request.args.get("user_id", 1))
        reports = db.get_user_sent_reports(user_id)
        return jsonify({"success": True, "data": reports})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400

@app.route("/api/provider/received-reports", methods=["GET"])
def get_provider_reports():
    """Fetches incoming elder health reports for a provider"""
    try:
        provider_id = int(request.args.get("provider_id", 1))
        reports = db.get_provider_received_reports(provider_id)
        return jsonify({"success": True, "data": reports})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400

# =========================================================================
# RECOVERY TRACKING & CONDITION-BASED RECOMMENDATION ENDPOINTS
# =========================================================================

@app.route("/api/recovery/recommendations", methods=["GET", "POST"])
def get_condition_recommendations():
    """
    Returns condition-based therapeutic activity recommendations tailored to
    the elder's reported pain, ADL status, and chronic conditions.
    """
    try:
        if request.method == "POST":
            payload = request.get_json() or {}
            assessment_data = payload.get("assessment_data", payload)
            prediction_data = payload.get("prediction_data", {})
        else:
            assessment_data = {
                "pain_present": int(request.args.get("pain_present", 1)),
                "pain_location": request.args.get("pain_location", "Knee"),
                "pain_level": float(request.args.get("pain_level", 4.5)),
                "walking": int(request.args.get("walking", 1)),
                "moving": int(request.args.get("moving", 1)),
                "eating": int(request.args.get("eating", 2)),
                "arthritis": int(request.args.get("arthritis", 1)),
                "hypertension": int(request.args.get("hypertension", 1)),
                "diabetes": int(request.args.get("diabetes", 0)),
                "heart_disease": int(request.args.get("heart_disease", 0)),
                "stroke": int(request.args.get("stroke", 0)),
                "respiratory_disease": int(request.args.get("respiratory_disease", 0)),
                "kidney_disease": int(request.args.get("kidney_disease", 0)),
            }
            prediction_data = {
                "health_risk_category": request.args.get("risk", "Moderate")
            }

        recs = db.generate_condition_activity_recommendations(assessment_data, prediction_data)
        return jsonify({
            "success": True,
            "data": recs,
            "total_count": len(recs)
        })
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400

@app.route("/api/recovery/tasks", methods=["GET", "POST"])
def handle_recovery_tasks():
    """Retrieves or adds active daily tasks for an elder user"""
    try:
        if request.method == "POST":
            data = request.get_json() or {}
            user_id = int(data.get("user_id", 1))
            title = data.get("title", "").strip()
            category = data.get("category", "Mobility & Strength")
            target_frequency = data.get("target_frequency", "Daily")
            condition_target = data.get("condition_target", "General Recovery")
            instruction = data.get("instruction", "")
            benefit = data.get("benefit", "")
            duration_mins = int(data.get("duration_mins", 15))
            icon = data.get("icon", "fa-solid fa-person-walking")

            if not title:
                return jsonify({"success": False, "error": "Task title is required."}), 400

            result = db.add_user_recovery_task(
                user_id=user_id,
                title=title,
                category=category,
                target_frequency=target_frequency,
                condition_target=condition_target,
                instruction=instruction,
                benefit=benefit,
                duration_mins=duration_mins,
                icon=icon
            )
            return jsonify({
                "success": True,
                "message": f"Daily task '{title}' successfully added!",
                "data": result
            })
        else:
            user_id = int(request.args.get("user_id", 1))
            target_date = request.args.get("date", None)
            result = db.get_user_recovery_tasks(user_id=user_id, target_date=target_date)
            return jsonify({"success": True, "data": result})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400

@app.route("/api/recovery/tasks/bulk-add", methods=["POST"])
def bulk_add_tasks():
    """Bulk adds recommended activities from the report into daily task list"""
    try:
        data = request.get_json() or {}
        user_id = int(data.get("user_id", 1))
        activities = data.get("activities", [])
        if not activities:
            return jsonify({"success": False, "error": "No activities provided to add."}), 400

        result = db.bulk_add_user_recovery_tasks(user_id=user_id, activities=activities)
        return jsonify({
            "success": True,
            "message": f"{len(activities)} condition-based activities added to your daily task schedule!",
            "data": result
        })
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400

@app.route("/api/recovery/tasks/toggle", methods=["POST"])
def toggle_task():
    """Toggles completion of a daily recovery task"""
    try:
        data = request.get_json() or {}
        user_id = int(data.get("user_id", 1))
        task_id = int(data.get("task_id", 0)) if data.get("task_id") else 0
        task_title = data.get("task_title", "").strip()
        log_date = data.get("log_date", None)

        if not task_id and task_title:
            conn = db.get_db_connection()
            cursor = conn.cursor()
            cursor.execute("SELECT id FROM daily_recovery_tasks WHERE user_id = ? AND lower(title) = lower(?) AND is_active = 1", (user_id, task_title))
            row = cursor.fetchone()
            conn.close()
            if row:
                task_id = row['id']

        if not task_id:
            return jsonify({"success": False, "error": "task_id or valid task_title is required."}), 400

        result = db.toggle_task_completion(user_id=user_id, task_id=task_id, log_date=log_date)
        return jsonify(result)
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400

@app.route("/api/recovery/tasks/<int:task_id>", methods=["DELETE"])
def delete_task(task_id):
    """Deletes an active daily recovery task"""
    try:
        user_id = int(request.args.get("user_id", 1))
        result = db.delete_user_recovery_task(user_id=user_id, task_id=task_id)
        return jsonify({"success": True, "message": "Task removed.", "data": result})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400

@app.route("/api/recovery/progress", methods=["GET"])
def get_recovery_progress():
    """
    Returns time-series recovery progress data for Chart.js:
    adherence rate (%), recovery health index (0-100), and pain level trajectory.
    """
    try:
        user_id = int(request.args.get("user_id", 1))
        days = int(request.args.get("days", 14))
        chart_data = db.get_recovery_progress_chart_data(user_id=user_id, days=days)
        return jsonify({"success": True, "data": chart_data})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400

@app.route("/api/recovery/log-vitals", methods=["POST"])
def log_recovery_vitals():
    """Logs daily pain reduction or functional mobility note"""
    try:
        data = request.get_json() or {}
        user_id = int(data.get("user_id", 1))
        log_date = data.get("log_date", None)
        pain_level = data.get("pain_level", None)
        mobility_score = data.get("mobility_score", None)
        notes = data.get("notes", "")

        result = db.log_recovery_daily_vitals(
            user_id=user_id,
            log_date=log_date,
            pain_level=pain_level,
            mobility_score=mobility_score,
            notes=notes
        )
        return jsonify(result)
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400

# =========================================================================
# AUDIO INTAKE, VOICE AUTO-FILL & BILINGUAL CLINICAL NLP
# =========================================================================

@app.route("/api/audio/extract-form", methods=["POST"])
def audio_extract_form():
    """
    Parses speech transcript (Hindi, English, or Hinglish) and extracts
    ADL scores (0, 1, 2), age, gender, pain, chronic conditions, and medications.
    Generates bilingual voice assistant prompt highlighting missing fields.
    """
    try:
        data = request.get_json() or {}
        transcript = data.get("transcript", "").strip()
        lang_hint = data.get("language", "hi-IN")
        current_state = data.get("current_state", {})
        if not transcript:
            return jsonify({
                "success": False,
                "error": "No transcript provided to analyze."
            }), 400

        result = nlp.extract_clinical_entities_from_text(transcript, lang_hint=lang_hint, prior_state=current_state)
        return jsonify(result)
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400

@app.route("/api/audio/upload", methods=["POST"])
def audio_upload_and_extract():
    """
    Accepts uploaded audio file (.wav, .flac, .mp3, etc.), transcribes speech,
    and extracts clinical entities into form fields with bilingual voice feedback.
    """
    try:
        if "audio" not in request.files and "file" not in request.files:
            return jsonify({"success": False, "error": "No audio file uploaded."}), 400

        audio_file = request.files.get("audio") or request.files.get("file")
        language = request.form.get("language", "hi-IN")

        suffix = os.path.splitext(audio_file.filename)[1] or ".wav"
        with tempfile.NamedTemporaryFile(delete=False, suffix=suffix) as tmp:
            tmp_path = tmp.name
            audio_file.save(tmp_path)

        try:
            ok, transcript, err_msg = nlp.transcribe_audio_file(tmp_path, language=language)
            if not ok or not transcript:
                # Fallback: if server speech recognition failed (e.g. format issue), return helpful hint
                return jsonify({
                    "success": False,
                    "error": f"Audio transcription could not be completed: {err_msg}",
                    "hint": "Please try recording via the live browser microphone or use a .wav audio file."
                }), 400

            result = nlp.extract_clinical_entities_from_text(transcript, lang_hint=language)
            return jsonify(result)
        finally:
            if os.path.exists(tmp_path):
                os.remove(tmp_path)
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400

# =========================================================================
# STANDARD 800-RESIDENT COHORT BENCHMARK MATCHING
# =========================================================================

@app.route("/api/benchmark/compare", methods=["GET", "POST"])
def compare_with_cohort_benchmarks():
    """
    Compares the elder's assessment metrics against standard cohort data
    (800-resident dataset averages, risk distribution, and percentiles).
    """
    try:
        user_id = int(request.args.get("user_id", 1))

        adl_score_param = request.args.get("adl_score")
        health_score_param = request.args.get("health_score")
        pain_level_param = request.args.get("pain_level")

        if adl_score_param is None or health_score_param is None:
            conn = db.get_db_connection()
            cursor = conn.cursor()
            cursor.execute("SELECT * FROM health_assessments WHERE user_id = ? ORDER BY id DESC LIMIT 1", (user_id,))
            latest = cursor.fetchone()
            conn.close()
            if latest:
                adl_score = float(latest['adl_score'] if latest['adl_score'] is not None else 66.7)
                health_score = float(latest['health_score'] if latest['health_score'] is not None else 70.0)
                asmt_data = json.loads(latest['assessment_data'] or '{}')
                pain_level = float(asmt_data.get('pain_level', 4.0))
                age = int(asmt_data.get('age', 74))
            else:
                adl_score = 66.7
                health_score = 70.0
                pain_level = 4.0
                age = 74
        else:
            adl_score = float(adl_score_param)
            health_score = float(health_score_param)
            pain_level = float(pain_level_param or 4.0)
            age = int(request.args.get("age", 74))

        # Standard Cohort Statistics from 800-resident dataset
        if engine.df_dataset is not None and len(engine.df_dataset) > 0:
            df = engine.df_dataset
            cohort_size = len(df)
            cohort_avg_adl = round(float(df['adl_score'].mean()), 1)
            score_col = 'health_status_score' if 'health_status_score' in df.columns else 'health_status_score_proxy'
            cohort_avg_health = round(float(df[score_col].mean()), 1)
            cohort_avg_pain = round(float(df['pain_level'].mean()), 1)
            cohort_avg_age = round(float(df['age'].mean()), 1)
            cohort_avg_meds = round(float(df['medication_count'].mean()), 1)

            adl_percentile = round(float((df['adl_score'] <= adl_score).mean() * 100), 1)
            health_percentile = round(float((df[score_col] <= health_score).mean() * 100), 1)
        else:
            cohort_size = 800
            cohort_avg_adl = 74.2
            cohort_avg_health = 68.5
            cohort_avg_pain = 4.3
            cohort_avg_age = 74.6
            cohort_avg_meds = 3.6
            adl_percentile = 62.0
            health_percentile = 65.0

        adl_diff = round(adl_score - cohort_avg_adl, 1)
        health_diff = round(health_score - cohort_avg_health, 1)
        pain_diff = round(pain_level - cohort_avg_pain, 1)

        insights = []
        if adl_diff >= 0:
            insights.append(f"ADL Independence is {adl_diff}% higher than peer standard cohort average ({cohort_avg_adl}%).")
        else:
            insights.append(f"ADL score is {abs(adl_diff)}% below peer cohort average ({cohort_avg_adl}%). Targeted physical retraining recommended.")

        if pain_diff <= 0:
            insights.append(f"Pain rating ({pain_level}/10) is lower than cohort average ({cohort_avg_pain}/10).")
        else:
            insights.append(f"Pain rating ({pain_level}/10) exceeds cohort average ({cohort_avg_pain}/10) by {pain_diff} points.")

        return jsonify({
            "success": True,
            "user_metrics": {
                "adl_score": adl_score,
                "health_score": health_score,
                "pain_level": pain_level,
                "age": age,
                "adl_percentile": adl_percentile,
                "health_percentile": health_percentile
            },
            "cohort_benchmarks": {
                "cohort_size": cohort_size,
                "average_adl_score": cohort_avg_adl,
                "average_health_score": cohort_avg_health,
                "average_pain_level": cohort_avg_pain,
                "average_age": cohort_avg_age,
                "average_medication_count": cohort_avg_meds,
                "risk_distribution": {
                    "Low": "35%",
                    "Moderate": "48%",
                    "High": "17%"
                }
            },
            "comparisons": {
                "adl_diff": adl_diff,
                "health_diff": health_diff,
                "pain_diff": pain_diff,
                "insights": insights
            }
        })
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400

# =========================================================================
# 7-DAY RECOVERY CYCLE & DAILY PROOF / MICRO-ASSESSMENT
# =========================================================================

@app.route("/api/cycle/current", methods=["GET"])
def get_current_seven_day_cycle():
    """Returns active or specified 7-day health improvement cycle, daily tasks, proofs, and trajectory"""
    try:
        user_id = int(request.args.get("user_id", 1))
        cycle_id = request.args.get("cycle_id")
        cid = int(cycle_id) if cycle_id else None
        summary = db.get_seven_day_cycle_summary(user_id, cycle_id=cid)
        return jsonify({
            "success": True,
            "data": summary
        })
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400

@app.route("/api/cycle/daily-log", methods=["POST"])
def submit_cycle_daily_proof_log():
    """
    Submits daily checklist proof + micro-assessment.
    Flags decompensation if pain spikes or vitality collapses.
    """
    try:
        payload = request.get_json() or {}
        user_id = int(payload.get("user_id", 1))
        day_number = int(payload.get("day_number", 1))

        result = db.submit_cycle_daily_proof(user_id, day_number, payload)
        if isinstance(result, dict) and not result.get("success", True):
            return jsonify(result), 400

        summary = db.get_seven_day_cycle_summary(user_id)

        return jsonify({
            "success": True,
            "data": result,
            "summary": summary
        })
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400

@app.route("/api/cycle/history", methods=["GET"])
def get_cycle_history():
    """Returns chronological list of all active and completed 7-day care cycles for user"""
    try:
        user_id = int(request.args.get("user_id", 1))
        history = db.get_user_cycles_history(user_id)
        return jsonify({
            "success": True,
            "data": history
        })
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400

@app.route("/api/cycle/regenerate", methods=["POST"])
def regenerate_cycle():
    """Archives active cycle as Completed and generates new 7-Day cycle tailored to latest assessment"""
    try:
        payload = request.get_json() or {}
        user_id = int(payload.get("user_id", 1))
        assessment_id = payload.get("assessment_id")
        aid = int(assessment_id) if assessment_id else None

        new_summary = db.regenerate_seven_day_cycle(user_id, assessment_id=aid, force=True)
        return jsonify({
            "success": True,
            "message": f"Cycle #{new_summary.get('cycle_number', 1)} successfully generated based on assessment!",
            "data": new_summary
        })
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400

@app.route("/api/cycle/complete", methods=["POST"])
def complete_cycle():
    """Explicitly marks active cycle as Completed and archived in history"""
    try:
        payload = request.get_json() or {}
        user_id = int(payload.get("user_id", 1))
        cycle_id = payload.get("cycle_id")
        cid = int(cycle_id) if cycle_id else None

        db.complete_seven_day_cycle(user_id, cycle_id=cid)
        summary = db.get_seven_day_cycle_summary(user_id, cycle_id=cid)
        return jsonify({
            "success": True,
            "message": "7-Day cycle successfully archived to history.",
            "data": summary
        })
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400

# =========================================================================
# EMERGENCY SOS PROTOCOL, REAL-TIME GEOLOCATION & HOSPITAL LOCATOR
# =========================================================================

@app.route("/api/hospitals/nearby", methods=["GET"])
def get_nearby_hospitals():
    """
    Locates verified real emergency hospitals within ~25 km based on elder's live GPS coordinates and detected/selected city.
    Computes geodesic distance (km) and returns one-click call links, ambulance helplines & Google Maps navigation.
    """
    try:
        from backend import emergency_locator
        lat = float(request.args.get("lat", 28.9800))
        lon = float(request.args.get("lon", 77.7064))
        city = request.args.get("city", "").strip() or None
        radius = int(request.args.get("radius", 25000))
        limit = int(request.args.get("limit", 5))

        result = emergency_locator.get_real_nearby_hospitals(
            lat, lon, city=city, radius_meters=radius, limit=limit, max_distance_km=25.0
        )
        return jsonify(result)
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400

@app.route("/api/location/detect", methods=["GET"])
def detect_client_location():
    """
    Detects elder's actual physical city, region and coordinates via IP geolocation.
    Ensures that elders on localhost or desktop browsers without GPS receive hospitals for their actual city.
    """
    try:
        from backend import emergency_locator
        loc_data = emergency_locator.detect_ip_location(request)
        return jsonify({"success": True, **loc_data})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400

@app.route("/api/cities/supported", methods=["GET"])
def get_supported_cities_endpoint():
    """Returns list of supported Indian cities with 24/7 verified emergency hospital coverage"""
    try:
        from backend import emergency_locator
        return jsonify({
            "success": True,
            "cities": emergency_locator.get_supported_cities()
        })
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400

@app.route("/api/tts", methods=["GET"])
def stream_text_to_speech():
    """
    High-fidelity Text-to-Speech audio streaming endpoint using neural gTTS.
    Returns real MP3 audio stream for Hindi and English voice instructions.
    Solves missing Windows speech packs and silent browser TTS failures permanently.
    """
    try:
        from gtts import gTTS

        raw_text = request.args.get("text", "").strip()
        lang = request.args.get("lang", "hi").strip().lower()

        if not raw_text:
            return jsonify({"success": False, "error": "text query param is required."}), 400

        # Sanitize and truncate overly long text
        clean_text = raw_text.replace("*", " ").replace("#", " ").replace("_", " ").strip()
        if len(clean_text) > 450:
            clean_text = clean_text[:447] + "..."

        tts_lang = "hi" if "hi" in lang else "en"
        cache_key = hashlib.md5(f"{tts_lang}:{clean_text}".encode("utf-8")).hexdigest()

        if cache_key in TTS_CACHE:
            return send_file(io.BytesIO(TTS_CACHE[cache_key]), mimetype="audio/mpeg")

        tts = gTTS(text=clean_text, lang=tts_lang, slow=False)
        fp = io.BytesIO()
        tts.write_to_fp(fp)
        audio_bytes = fp.getvalue()

        # Cache in memory (evict oldest if cache exceeds 200 items)
        if len(TTS_CACHE) > 200:
            TTS_CACHE.pop(next(iter(TTS_CACHE)))
        TTS_CACHE[cache_key] = audio_bytes

        return send_file(io.BytesIO(audio_bytes), mimetype="audio/mpeg")
    except Exception as e:
        app.logger.warning("TTS audio generation error: %s", e)
        return jsonify({"success": False, "error": str(e)}), 500

@app.route("/api/sos/trigger", methods=["POST"])
def trigger_emergency_sos():
    """
    Triggers immediate SOS dispatch when elder reports acute distress or decompensation.
    STRICT REQUIREMENT: Voice input transcript is mandatory before dispatch.
    Automatically logs verified GPS coordinates, notifies family members,
    alerts closest real hospitals within 20 km, and provides emergency first aid guidance in Hindi & English.
    """
    try:
        payload = request.get_json() or {}
        user_id = int(payload.get("user_id", 1))
        audio_transcript = payload.get("audio_transcript", "").strip()
        emergency_type = payload.get("emergency_type", "Acute Health Distress")
        user_vitals = payload.get("vitals", None)
        user_location = payload.get("user_location") or payload.get("location", None)

        if not audio_transcript:
            return jsonify({
                "success": False,
                "voice_required": True,
                "error": "Voice input is mandatory to trigger Emergency SOS. Please record or speak your emergency note before transmitting."
            }), 400

        dispatch_result = db.dispatch_emergency_sos(
            user_id=user_id,
            audio_transcript=audio_transcript,
            emergency_type=emergency_type,
            user_vitals=user_vitals,
            user_location=user_location
        )

        status_code = 200 if dispatch_result.get("success") else 400
        return jsonify(dispatch_result), status_code
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400

@app.route("/api/sos/dispatches", methods=["GET"])
def get_sos_dispatches():
    """Retrieves emergency dispatch history for user with location and hospital metrics"""
    try:
        user_id = int(request.args.get("user_id", 1))
        conn = db.get_db_connection()
        cursor = conn.cursor()
        cursor.execute("""
            SELECT * FROM emergency_sos_dispatches
            WHERE user_id = ?
            ORDER BY id DESC LIMIT 10
        """, (user_id,))
        rows = cursor.fetchall()
        conn.close()

        dispatches = []
        for r in rows:
            d = dict(r)
            d['user_vitals_snapshot'] = json.loads(d.get('user_vitals_snapshot') or '{}')
            d['family_contacts_notified'] = json.loads(d.get('family_contacts_notified') or '[]')
            d['hospitals_alerted'] = json.loads(d.get('hospitals_alerted') or '[]')
            if d.get('latitude') and d.get('longitude'):
                d['user_location'] = {
                    "latitude": d.get('latitude'),
                    "longitude": d.get('longitude'),
                    "address": d.get('location_address', ''),
                    "google_maps_pin": d.get('google_maps_url', f"https://www.google.com/maps?q={d.get('latitude')},{d.get('longitude')}")
                }
            dispatches.append(d)

        return jsonify({"success": True, "data": dispatches})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400

# =========================================================================
# ELDER SUGAR, HEART RATE & BLOOD PRESSURE (BP) TRACKER ENDPOINTS
# =========================================================================

@app.route("/api/vitals/tracker", methods=["GET", "POST"])
def elder_vitals_tracker():
    """GET: Retrieve elder's Sugar, Heart Rate & BP history + chart data. POST: Log a new reading."""
    if request.method == "GET":
        try:
            user_id = int(request.args.get("user_id", 1))
            days = int(request.args.get("days", 30))
            limit = int(request.args.get("limit", 100))
            data = db.get_elder_vitals_logs(user_id=user_id, days=days, limit=limit)
            return jsonify({"success": True, "data": data})
        except Exception as e:
            return jsonify({"success": False, "error": str(e)}), 400

    # POST: Add a new Sugar / Heart Rate / BP reading
    try:
        payload = request.get_json() or {}
        user_id = int(payload.get("user_id") or 1)
        saved, err = db.add_elder_vital_log(user_id=user_id, data=payload)
        if err:
            return jsonify({"success": False, "error": err}), 400
        return jsonify({
            "success": True,
            "message": "Vitals reading recorded and analyzed.",
            "data": saved,
            "guidance": saved.get("guidance", [])
        })
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400

@app.route("/api/vitals/tracker/<int:log_id>", methods=["DELETE"])
def delete_elder_vital_entry(log_id):
    """Delete a specific Sugar / Heart Rate / BP reading belonging to the user."""
    try:
        user_id = int(request.args.get("user_id") or (request.get_json(silent=True) or {}).get("user_id") or 1)
        deleted = db.delete_elder_vital_log(user_id=user_id, log_id=log_id)
        if not deleted:
            return jsonify({"success": False, "error": "Reading not found or access denied."}), 404
        return jsonify({"success": True, "message": "Vitals reading removed."})
    except Exception as e:
        return jsonify({"success": False, "error": str(e)}), 400

if __name__ == "__main__":
    port = int(os.environ.get("PORT", 5000))
    print(f"Starting Elder Health Risk Assessment Platform on http://localhost:{port}")
    app.run(host="0.0.0.0", port=port, debug=False)

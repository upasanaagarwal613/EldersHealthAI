"""
Comprehensive Automated Test Suite for Elder Health Risk Assessment Platform
"""

import unittest
import json
import urllib.request
from backend.ml_engine import engine
from backend.app import app
from backend import database as db

class TestElderHealthPlatform(unittest.TestCase):
    def setUp(self):
        self.app = app.test_client()
        self.app.testing = True

    def test_dataset_loaded(self):
        """Verify 800 records are present in the dataset"""
        self.assertIsNotNone(engine.df_dataset)
        self.assertEqual(len(engine.df_dataset), 800)
        self.assertGreaterEqual(len(engine.df_dataset.columns), 36)

    def test_adl_calculation(self):
        """Test ADL score formula and classification"""
        # All 0s = 100% Independent (0 dependent activities)
        score, status, total = engine.calculate_adl(0, 0, 0, 0, 0, 0)
        self.assertEqual(score, 100.0)
        self.assertEqual(status, "Independent")
        self.assertEqual(total, 0)

        # 4 out of 6 dependent = 33.33% Dependent
        score, status, total = engine.calculate_adl(0, 0, 1, 1, 1, 1)
        self.assertAlmostEqual(score, 33.33, places=1)
        self.assertEqual(status, "Dependent")
        self.assertEqual(total, 4)

        # 2 out of 6 dependent = 66.67% Dependent
        score, status, total = engine.calculate_adl(0, 0, 0, 0, 1, 1)
        self.assertAlmostEqual(score, 66.67, places=1)
        self.assertEqual(status, "Dependent")
        self.assertEqual(total, 2)

    def test_bmi_calculation(self):
        """Test BMI calculation and clinical categories"""
        bmi, cat = engine.calculate_bmi(60, 160)
        self.assertAlmostEqual(bmi, 23.44, places=1)
        self.assertEqual(cat, "Normal weight")

        bmi_low, cat_low = engine.calculate_bmi(40, 165)
        self.assertEqual(cat_low, "Underweight")

    def test_predict_high_risk(self):
        """Test high risk prediction for dependent multi-comorbid profile"""
        profile = {
            'age': 88, 'gender': 'F', 'weight_kg': 48.0, 'height_cm': 160.0,
            'eating': 1, 'bathing': 1, 'dressing': 1, 'toileting': 1, 'moving': 1, 'walking': 1,
            'cognition_score': 38.0, 'depression_score': 9.0, 'pain_present': 1, 'pain_level': 7.0,
            'diabetes': 1, 'hypertension': 1, 'heart_disease': 1, 'stroke': 1, 'kidney_disease': 1,
            'medication_count': 6
        }
        res = engine.predict(profile)
        self.assertEqual(res['calculated_metrics']['adl_status'], 'Dependent')
        self.assertEqual(res['calculated_metrics']['polypharmacy_flag'], 1)
        self.assertEqual(res['predictions']['health_risk_category'], 'High')
        self.assertEqual(res['predictions']['care_requirement'], 'High-level assistance and frequent monitoring')
        self.assertLess(res['predictions']['health_status_score'], 50.0)

    def test_predict_low_risk(self):
        """Test low risk prediction for healthy independent profile"""
        profile = {
            'age': 67, 'gender': 'F', 'weight_kg': 58.0, 'height_cm': 165.0,
            'eating': 0, 'bathing': 0, 'dressing': 0, 'toileting': 0, 'moving': 0, 'walking': 0,
            'cognition_score': 92.0, 'depression_score': 1.0, 'pain_present': 0, 'pain_level': 0.0,
            'diabetes': 0, 'hypertension': 0, 'heart_disease': 0, 'stroke': 0,
            'medication_count': 1
        }
        res = engine.predict(profile)
        self.assertEqual(res['calculated_metrics']['adl_status'], 'Independent')
        self.assertEqual(res['predictions']['health_risk_category'], 'Low')
        self.assertEqual(res['predictions']['care_requirement'], 'Basic preventive care and routine monitoring')
        self.assertGreaterEqual(res['predictions']['health_status_score'], 70.0)

    def test_api_routes(self):
        """Test Flask web and REST API endpoints"""
        # GET /
        res = self.app.get('/')
        self.assertEqual(res.status_code, 200)

        # GET /api/health
        res = self.app.get('/api/health')
        self.assertEqual(res.status_code, 200)
        data = json.loads(res.data)
        self.assertEqual(data['status'], 'healthy')

        # GET /api/metadata
        res = self.app.get('/api/metadata')
        self.assertEqual(res.status_code, 200)
        data = json.loads(res.data)
        self.assertTrue(data['success'])
        self.assertEqual(data['metadata']['dataset_summary']['total_records'], 800)

        # POST /api/predict
        res = self.app.post('/api/predict', json={'age': 75, 'eating': 2, 'bathing': 2, 'dressing': 2, 'toileting': 2, 'moving': 1, 'walking': 0})
        self.assertEqual(res.status_code, 200)
        data = json.loads(res.data)
        self.assertTrue(data['success'])
        self.assertIn('predictions', data['data'])

        # GET /api/residents
        res = self.app.get('/api/residents?page=1&page_size=10&risk=High')
        self.assertEqual(res.status_code, 200)
        data = json.loads(res.data)
        self.assertTrue(data['success'])
        self.assertEqual(len(data['data']['records']), 10)

        # GET /api/residents/10
        res = self.app.get('/api/residents/10')
        self.assertEqual(res.status_code, 200)
        data = json.loads(res.data)
        self.assertTrue(data['success'])
        self.assertEqual(data['data']['resident_id'], 10)

    def test_email_and_phone_validation(self):
        """Test domain restriction (@gmail.com, @yahoo.com, @eldercair.in) and 10-digit phone format"""
        import backend.database as db
        # Valid domains
        for em in ['elder@gmail.com', 'family@yahoo.com', 'nurse@eldercair.in']:
            ok, _ = db.validate_email_domain(em)
            self.assertTrue(ok)
        # Invalid domains
        for em in ['bad@hotmail.com', 'unknown@randomdomain.xyz', 'test@other.org']:
            ok, msg = db.validate_email_domain(em)
            self.assertFalse(ok)
            self.assertIn("not allowed", msg)

        # Valid 10-digit mobile
        for ph in ['9876543210', '+91 98123 45678', '9811122233', '8888877777']:
            ok, _ = db.validate_phone_number(ph)
            self.assertTrue(ok)
        # Invalid phone
        for ph in ['12345', '5987654321', 'abcdefghij', '123']:
            ok, _ = db.validate_phone_number(ph)
            self.assertFalse(ok)

    def test_account_creation_flows(self):
        """Comprehensive tests for account creation (Elder, Provider, Admin, error handling)"""
        import random
        rnum = random.randint(10000, 99999)
        rnum2 = random.randint(10000, 99999)

        # 1. Successful Elder User registration
        res = self.app.post('/api/auth/register', json={
            'role': 'user',
            'full_name': f'Elder Test {rnum}',
            'email': f'elder_{rnum}@gmail.com',
            'password': 'Password@123',
            'phone': f'98110{rnum}',
            'age': 75,
            'gender': 'M',
            'blood_group': 'B+',
            'address': '123 Test Street'
        })
        self.assertEqual(res.status_code, 200)
        data = json.loads(res.data)
        self.assertTrue(data['success'])
        self.assertEqual(data['user']['role'], 'user')

        # 2. Duplicate email registration error
        res_dup = self.app.post('/api/auth/register', json={
            'role': 'user',
            'full_name': 'Duplicate User',
            'email': f'elder_{rnum}@gmail.com',
            'password': 'Password@123',
            'phone': '9899988877'
        })
        self.assertEqual(res_dup.status_code, 400)
        data_dup = json.loads(res_dup.data)
        self.assertFalse(data_dup['success'])
        self.assertIn('already exists', data_dup['error'])

        # 3. Duplicate phone registration error
        res_dup_ph = self.app.post('/api/auth/register', json={
            'role': 'user',
            'full_name': 'Duplicate Phone User',
            'email': f'diff_{rnum}@yahoo.com',
            'password': 'Password@123',
            'phone': f'98110{rnum}'
        })
        self.assertEqual(res_dup_ph.status_code, 400)
        data_dup_ph = json.loads(res_dup_ph.data)
        self.assertFalse(data_dup_ph['success'])
        self.assertIn('already registered', data_dup_ph['error'])

        # 4. Invalid email domain rejection
        res_inv_domain = self.app.post('/api/auth/register', json={
            'role': 'user',
            'full_name': 'Bad Domain User',
            'email': 'baddomain@outlook.com',
            'password': 'Password@123',
            'phone': '9833322211'
        })
        self.assertEqual(res_inv_domain.status_code, 400)
        data_inv = json.loads(res_inv_domain.data)
        self.assertFalse(data_inv['success'])
        self.assertIn('not allowed', data_inv['error'])

        # 5. Invalid phone format rejection
        res_inv_ph = self.app.post('/api/auth/register', json={
            'role': 'user',
            'full_name': 'Bad Phone User',
            'email': f'goodemail_{rnum}@eldercair.in',
            'password': 'Password@123',
            'phone': '12345'
        })
        self.assertEqual(res_inv_ph.status_code, 400)
        data_inv_ph = json.loads(res_inv_ph.data)
        self.assertFalse(data_inv_ph['success'])
        self.assertIn('valid 10-digit', data_inv_ph['error'])

        # 6. Weak password rejections
        # 6a. Length < 8
        res_short = self.app.post('/api/auth/register', json={
            'role': 'user', 'full_name': 'Short Pass', 'email': f'short_{rnum}@gmail.com', 'password': 'Pass1!'
        })
        self.assertEqual(res_short.status_code, 400)
        self.assertIn('at least 8 characters', json.loads(res_short.data)['error'])

        # 6b. No uppercase
        res_no_upper = self.app.post('/api/auth/register', json={
            'role': 'user', 'full_name': 'No Upper', 'email': f'noupper_{rnum}@gmail.com', 'password': 'password@123'
        })
        self.assertEqual(res_no_upper.status_code, 400)
        self.assertIn('uppercase', json.loads(res_no_upper.data)['error'])

        # 6c. No lowercase
        res_no_lower = self.app.post('/api/auth/register', json={
            'role': 'user', 'full_name': 'No Lower', 'email': f'nolower_{rnum}@gmail.com', 'password': 'PASSWORD@123'
        })
        self.assertEqual(res_no_lower.status_code, 400)
        self.assertIn('lowercase', json.loads(res_no_lower.data)['error'])

        # 6d. No number
        res_no_num = self.app.post('/api/auth/register', json={
            'role': 'user', 'full_name': 'No Num', 'email': f'nonum_{rnum}@gmail.com', 'password': 'Password@xyz'
        })
        self.assertEqual(res_no_num.status_code, 400)
        self.assertIn('number', json.loads(res_no_num.data)['error'])

        # 6e. No special char
        res_no_spec = self.app.post('/api/auth/register', json={
            'role': 'user', 'full_name': 'No Spec', 'email': f'nospec_{rnum}@gmail.com', 'password': 'Password123'
        })
        self.assertEqual(res_no_spec.status_code, 400)
        self.assertIn('special character', json.loads(res_no_spec.data)['error'])

        # 7. Successful Care Provider registration
        res_prv = self.app.post('/api/auth/register', json={
            'role': 'provider',
            'full_name': f'Nurse Joy {rnum2}',
            'email': f'nurse_{rnum2}@eldercair.in',
            'password': 'Password@123',
            'phone': f'98220{rnum2}',
            'qualification': 'Senior Geriatric Aide',
            'experience_years': 7,
            'hourly_rate': 650.0
        })
        self.assertEqual(res_prv.status_code, 200)
        data_prv = json.loads(res_prv.data)
        self.assertTrue(data_prv['success'])
        self.assertEqual(data_prv['user']['role'], 'provider')

    def test_login_and_family_credentials_access(self):
        """Test email or phone login, and family member logging into Elder Space"""
        # 1. Elder login by email
        res = self.app.post('/api/auth/login', json={'email': 'user@eldercair.in', 'password': 'User@123'})
        self.assertEqual(res.status_code, 200)
        data = json.loads(res.data)
        self.assertTrue(data['success'])
        elder_id = data['user']['id']

        # 2. Elder login by 10-digit phone
        res_phone = self.app.post('/api/auth/login', json={'phone': '9876543210', 'password': 'User@123'})
        self.assertEqual(res_phone.status_code, 200)
        self.assertTrue(json.loads(res_phone.data)['success'])

        # 3. Clean up any previous test family contact for Anita Verma before creation
        conn = db.get_db_connection()
        conn.cursor().execute("DELETE FROM family_members WHERE user_id = ? AND (phone = '9877766655' OR email = 'anita.v@gmail.com')", (elder_id,))
        conn.commit()
        conn.close()

        # Add a family member with login password
        res_fam = self.app.post('/api/user/family', json={
            'user_id': elder_id,
            'name': 'Anita Verma',
            'relationship': 'Daughter-in-law',
            'phone': '9877766655',
            'email': 'anita.v@gmail.com',
            'password': 'Anita@123'
        })
        self.assertEqual(res_fam.status_code, 200)
        fam_data = json.loads(res_fam.data)
        self.assertTrue(fam_data['success'])

        # 4. Family member logs in via email into Elder Space
        res_fam_login = self.app.post('/api/auth/login', json={'email': 'anita.v@gmail.com', 'password': 'Anita@123'})
        self.assertEqual(res_fam_login.status_code, 200)
        login_data = json.loads(res_fam_login.data)
        self.assertTrue(login_data['success'])
        self.assertEqual(login_data['user']['role'], 'family')
        self.assertEqual(login_data['user']['linked_elder_id'], elder_id)

        # 5. Family member logs in via phone number into Elder Space
        res_fam_ph_login = self.app.post('/api/auth/login', json={'phone': '9877766655', 'password': 'Anita@123'})
        self.assertEqual(res_fam_ph_login.status_code, 200)
        self.assertTrue(json.loads(res_fam_ph_login.data)['success'])

        # 6. Duplicate Validation Check: Attempting to save the exact same details again MUST fail with 400
        res_fam_dup = self.app.post('/api/user/family', json={
            'user_id': elder_id,
            'name': 'Anita Verma',
            'relationship': 'Daughter-in-law',
            'phone': '9877766655',
            'email': 'anita.v@gmail.com',
            'password': 'Anita@123'
        })
        self.assertEqual(res_fam_dup.status_code, 400)
        dup_data = json.loads(res_fam_dup.data)
        self.assertFalse(dup_data['success'])
        self.assertIn("Duplicate", dup_data['error'])

    def test_condition_activity_recommendations(self):
        """Test clinical condition-based therapeutic activity recommendations"""
        payload = {
            "assessment_data": {
                "pain_present": 1,
                "pain_location": "Knee",
                "pain_level": 5.0,
                "walking": 1,
                "moving": 1,
                "arthritis": 1,
                "hypertension": 1,
                "diabetes": 1
            },
            "prediction_data": {
                "health_risk_category": "Moderate"
            }
        }
        res = self.app.post('/api/recovery/recommendations', json=payload)
        self.assertEqual(res.status_code, 200)
        data = json.loads(res.data)
        self.assertTrue(data['success'])
        self.assertGreater(data['total_count'], 0)
        
        titles = [a['title'] for a in data['data']]
        # Check that knee/arthritis and hypertension activities are recommended
        self.assertTrue(any("Quad" in t or "Knee" in t for t in titles))
        self.assertTrue(any("Breathing" in t or "Post-Meal" in t for t in titles))

    def test_recovery_task_tracking_and_progress_chart(self):
        """Test daily recovery tasks checklist, toggle, and improvement progress chart"""
        user_id = 1
        
        # 1. Fetch user tasks
        res_tasks = self.app.get(f'/api/recovery/tasks?user_id={user_id}')
        self.assertEqual(res_tasks.status_code, 200)
        tasks_data = json.loads(res_tasks.data)
        self.assertTrue(tasks_data['success'])
        self.assertGreaterEqual(tasks_data['data']['total_tasks'], 1)
        first_task_id = tasks_data['data']['tasks'][0]['id']

        # 2. Add custom task
        res_add = self.app.post('/api/recovery/tasks', json={
            'user_id': user_id,
            'title': 'Evening Chamomile Tea & Calming Stretch',
            'category': 'Pain Relief',
            'target_frequency': 'Evening Routine',
            'condition_target': 'Insomnia & Knee Ease',
            'duration_mins': 10
        })
        self.assertEqual(res_add.status_code, 200)
        self.assertTrue(json.loads(res_add.data)['success'])

        # 3. Toggle task completion
        res_toggle = self.app.post('/api/recovery/tasks/toggle', json={
            'user_id': user_id,
            'task_id': first_task_id
        })
        self.assertEqual(res_toggle.status_code, 200)
        toggle_data = json.loads(res_toggle.data)
        self.assertTrue(toggle_data['success'])

        # 4. Fetch recovery progress chart series
        res_chart = self.app.get(f'/api/recovery/progress?user_id={user_id}&days=14')
        self.assertEqual(res_chart.status_code, 200)
        chart_data = json.loads(res_chart.data)
        self.assertTrue(chart_data['success'])
        self.assertEqual(len(chart_data['data']['labels']), 14)
        self.assertEqual(len(chart_data['data']['recovery_score']), 14)
        self.assertEqual(len(chart_data['data']['pain_levels']), 14)
        self.assertIn('avg_adherence_pct', chart_data['data']['summary'])

    def test_auto_add_recommendations_and_toggle_by_title(self):
        """Test auto-enrolling condition recommendations into daily tasks and toggling by title"""
        user_id = 1
        # 1. Fetch recommendations for an assessment
        rec_res = self.app.post('/api/recovery/recommendations', json={
            'assessment_data': {'pain_present': True, 'pain_location': 'Knee', 'arthritis': True},
            'prediction_data': {'health_risk_category': 'High'}
        })
        self.assertEqual(rec_res.status_code, 200)
        recs = json.loads(rec_res.data)['data']
        self.assertGreaterEqual(len(recs), 1)

        # 2. Auto bulk-add to tasks
        bulk_res = self.app.post('/api/recovery/tasks/bulk-add', json={
            'user_id': user_id,
            'activities': recs
        })
        self.assertEqual(bulk_res.status_code, 200)
        bulk_data = json.loads(bulk_res.data)
        self.assertTrue(bulk_data['success'])

        from backend import database as db
        conn = db.get_db_connection()
        conn.execute("DELETE FROM daily_task_logs WHERE user_id = ?", (user_id,))
        conn.commit()
        conn.close()

        # 4. Toggle task by title
        target_title = recs[0]['title']
        toggle_res = self.app.post('/api/recovery/tasks/toggle', json={
            'user_id': user_id,
            'task_title': target_title
        })
        self.assertEqual(toggle_res.status_code, 200)
        toggle_json = json.loads(toggle_res.data)
        self.assertTrue(toggle_json['success'])
        self.assertTrue(toggle_json['is_completed'])
        self.assertIn('recovery_index', toggle_json)
        self.assertIn('adherence_pct', toggle_json)

    def test_audio_form_extraction_bilingual(self):
        """Test bilingual Hindi/English NLP extraction, comprehensive ADL & disease audit, and voice prompts"""
        # 1. Partial transcript test (missing toileting & dressing)
        hindi_transcript = "Meri umar 76 saal hai, ghutne me dard hai level 6, diabetes hai aur 4 dawai roz leta hu. khana khud kha leta hu lekin nahane me madad chahiye aur chhadi se chalta hu."
        res = self.app.post('/api/audio/extract-form', json={'transcript': hindi_transcript, 'language': 'hi-IN'})
        self.assertEqual(res.status_code, 200)
        data = json.loads(res.data)
        self.assertTrue(data['success'])
        extracted = data['extracted']
        self.assertEqual(extracted.get('age'), 76)
        self.assertEqual(extracted.get('pain_present'), 1)
        self.assertEqual(extracted.get('pain_location'), 'Knee')
        self.assertEqual(extracted.get('pain_level'), 6.0)
        self.assertEqual(extracted.get('diabetes'), 1)
        self.assertEqual(extracted.get('medication_count'), 4)
        self.assertEqual(extracted.get('eating'), 2)
        self.assertEqual(extracted.get('bathing'), 1)
        self.assertEqual(extracted.get('walking'), 1)
        self.assertIn('hindi', data['feedback'])
        self.assertIn('english', data['feedback'])

        # Checklist audit checks
        self.assertIn('checklist', data)
        self.assertEqual(data['checklist']['eating']['status'], 'provided')
        self.assertEqual(data['checklist']['diseases']['status'], 'provided')
        self.assertEqual(data['checklist']['toileting']['status'], 'missing')
        self.assertIn('toileting', data['missing_fields'])
        self.assertGreaterEqual(len(data['inquiries']), 1)

        # 2. Comprehensive complete transcript test (all 15 core dimensions including weight, height, transferring, mood and hearing)
        full_transcript = "Main ek 75 saal ka purush hu, wazan 68 kilo hai, lambai 168 centimeter hai, koi bimari nahi hai, koi dard nahi hai, zero dawai leta hu, mood theek hai, sunai theek deta hai, khana khud kha leta hu, toilet khud jata hu, nahana khud kar leta hu, kapde khud pehan leta hu, bistar se khud uth jata hu, aur bina sahare chal leta hu."
        res_full = self.app.post('/api/audio/extract-form', json={'transcript': full_transcript, 'language': 'hi-IN'})
        self.assertEqual(res_full.status_code, 200)
        data_full = json.loads(res_full.data)
        self.assertTrue(data_full['success'])
        self.assertTrue(data_full['is_ready_for_assessment'])
        self.assertEqual(len(data_full['missing_fields']), 0)
        self.assertEqual(data_full['checklist']['gender']['status'], 'provided')
        self.assertEqual(data_full['checklist']['weight']['status'], 'provided')
        self.assertEqual(data_full['checklist']['height']['status'], 'provided')
        self.assertEqual(data_full['checklist']['eating']['status'], 'provided')
        self.assertEqual(data_full['checklist']['toileting']['status'], 'provided')
        self.assertEqual(data_full['checklist']['moving']['status'], 'provided')
        self.assertEqual(data_full['checklist']['diseases']['status'], 'provided')
        self.assertEqual(data_full['checklist']['mood']['status'], 'provided')
        self.assertEqual(data_full['checklist']['hearing']['status'], 'provided')

    def test_unlisted_voice_pain_location_extraction(self):
        """Test that unlisted/custom pain locations (e.g. Neck, Head, Hip, Chest, Wrist) are extracted for Other option"""
        from backend.nlp_extractor import extract_clinical_entities_from_text

        # 1. Hindi neck pain ("gardan me dard hai")
        r_neck = extract_clinical_entities_from_text("Meri gardan me dard hai level 6")
        self.assertEqual(r_neck['extracted'].get('pain_present'), 1)
        self.assertEqual(r_neck['extracted'].get('pain_location'), 'Neck')
        self.assertEqual(r_neck['extracted'].get('pain_location_other'), 'Neck')
        self.assertEqual(r_neck['extracted'].get('pain_level'), 6.0)

        # 2. Head pain ("sir dard hai")
        r_head = extract_clinical_entities_from_text("Mujhe sir me bohot dard rehta hai, level 8")
        self.assertEqual(r_head['extracted'].get('pain_present'), 1)
        self.assertEqual(r_head['extracted'].get('pain_location'), 'Head')
        self.assertEqual(r_head['extracted'].get('pain_location_other'), 'Head')
        self.assertEqual(r_head['extracted'].get('pain_level'), 8.0)

        # 3. Chest pain ("chest pain hai")
        r_chest = extract_clinical_entities_from_text("Mujhe chest pain hai level 5")
        self.assertEqual(r_chest['extracted'].get('pain_present'), 1)
        self.assertEqual(r_chest['extracted'].get('pain_location'), 'Chest')
        self.assertEqual(r_chest['extracted'].get('pain_location_other'), 'Chest')

        # 4. Hip pain ("hip me dard")
        r_hip = extract_clinical_entities_from_text("Mere hip me dard hai level 7")
        self.assertEqual(r_hip['extracted'].get('pain_present'), 1)
        self.assertEqual(r_hip['extracted'].get('pain_location'), 'Hip')
        self.assertEqual(r_hip['extracted'].get('pain_location_other'), 'Hip')

        # 5. Wrist pain ("kalai me dard hai")
        r_wrist = extract_clinical_entities_from_text("Meri kalai me dard hai level 4")
        self.assertEqual(r_wrist['extracted'].get('pain_present'), 1)
        self.assertEqual(r_wrist['extracted'].get('pain_location'), 'Wrist')
        self.assertEqual(r_wrist['extracted'].get('pain_location_other'), 'Wrist')

        # 6. Standard chip location (Knee) does NOT set pain_location_other
        r_knee = extract_clinical_entities_from_text("Ghutne me dard hai level 5")
        self.assertEqual(r_knee['extracted'].get('pain_present'), 1)
        self.assertEqual(r_knee['extracted'].get('pain_location'), 'Knee')
        self.assertFalse(r_knee['extracted'].get('pain_location_other'))

        # 7. Endpoint test /api/audio/extract-form
        res = self.app.post('/api/audio/extract-form', json={'transcript': 'Meri gardan me dard hai level 6', 'language': 'hi-IN'})
        self.assertEqual(res.status_code, 200)
        data = json.loads(res.data)
        self.assertTrue(data['success'])
        self.assertEqual(data['extracted']['pain_location'], 'Neck')
        self.assertEqual(data['extracted']['pain_location_other'], 'Neck')

    def test_text_to_speech_stream(self):
        """Test high-fidelity neural gTTS endpoint (/api/tts) for English and Hindi audio streaming"""
        # English MP3 stream
        res_en = self.app.get('/api/tts?text=ElderCare+AI+voice+test&lang=en')
        self.assertEqual(res_en.status_code, 200)
        self.assertEqual(res_en.content_type, 'audio/mpeg')
        self.assertGreater(len(res_en.data), 1000)

        # Hindi MP3 stream
        res_hi = self.app.get('/api/tts?text=नमस्ते+आवाज़+परीक्षण&lang=hi')
        self.assertEqual(res_hi.status_code, 200)
        self.assertEqual(res_hi.content_type, 'audio/mpeg')
        self.assertGreater(len(res_hi.data), 1000)

    def test_cohort_benchmark_matching(self):
        """Test standard 800-resident cohort benchmark comparison API"""
        res = self.app.get('/api/benchmark/compare?adl_score=83.3&health_score=75.0&pain_level=3.0&age=72')
        self.assertEqual(res.status_code, 200)
        data = json.loads(res.data)
        self.assertTrue(data['success'])
        self.assertEqual(data['cohort_benchmarks']['cohort_size'], 800)
        self.assertIn('average_adl_score', data['cohort_benchmarks'])
        self.assertIn('average_health_score', data['cohort_benchmarks'])
        self.assertIn('adl_percentile', data['user_metrics'])
        self.assertIn('insights', data['comparisons'])
        self.assertGreaterEqual(len(data['comparisons']['insights']), 1)

    def test_seven_day_cycle_proof_and_decompensation(self):
        """Test 7-Day improvement cycle, daily proof logging, trajectory calculation, and decompensation detection"""
        user_id = 1
        # 1. Fetch current cycle
        cycle_res = self.app.get(f'/api/cycle/current?user_id={user_id}')
        self.assertEqual(cycle_res.status_code, 200)
        cycle_data = json.loads(cycle_res.data)['data']
        self.assertEqual(len(cycle_data['days']), 7)

        # 2. Submit normal Day 1 proof
        log_res = self.app.post('/api/cycle/daily-log', json={
            'user_id': user_id,
            'day_number': 1,
            'completed_task_ids': ['task-1-1', 'task-1-2'],
            'proof_type': 'text',
            'proof_content': 'Done morning gentle leg stretches with deep breathing.',
            'pain_level': 3.0,
            'vitality_score': 4,
            'mobility_comfort': 'Smooth and confident'
        })
        self.assertEqual(log_res.status_code, 200)
        log_json = json.loads(log_res.data)
        self.assertTrue(log_json['success'])
        self.assertFalse(log_json['data']['decompensation_detected'])
        self.assertIn('trajectory', log_json['summary'])

        # 3. Test acute decompensation detection (pain spike >= 7.0 or vitality 1)
        decom_res = self.app.post('/api/cycle/daily-log', json={
            'user_id': user_id,
            'day_number': 2,
            'completed_task_ids': [],
            'proof_type': 'text',
            'proof_content': 'Severe sudden pain, unable to stand or walk today.',
            'pain_level': 8.5,
            'vitality_score': 1,
            'mobility_comfort': 'Severe Inability / Bedridden'
        })
        self.assertEqual(decom_res.status_code, 200)
        decom_json = json.loads(decom_res.data)
        self.assertTrue(decom_json['data']['decompensation_detected'])
        self.assertIn('pain spike', decom_json['data']['decompensation_reason'].lower())

    def test_emergency_sos_dispatch(self):
        """Test emergency SOS dispatch, audio transcription triage, hospital alert, and bilingual first aid"""
        user_id = 1
        sos_res = self.app.post('/api/sos/trigger', json={
            'user_id': user_id,
            'audio_transcript': 'Mujhe bohot tezz chest pain ho raha hai aur saans lene me dikkat ho rahi hai',
            'emergency_type': 'Acute Cardiac Distress'
        })
        self.assertEqual(sos_res.status_code, 200)
        sos_data = json.loads(sos_res.data)
        self.assertTrue(sos_data['success'])
        self.assertEqual(sos_data['severity'], 'Critical')
        self.assertIn('Cardiac', sos_data['symptom_category'])
        self.assertGreaterEqual(len(sos_data['hospitals_alerted']), 1)
        self.assertIn('hindi', sos_data['first_aid'])
        self.assertIn('english', sos_data['first_aid'])
        self.assertIn('medications', sos_data['first_aid'])

        # Verify history retrieval
        hist_res = self.app.get(f'/api/sos/dispatches?user_id={user_id}')
        self.assertEqual(hist_res.status_code, 200)
        hist_data = json.loads(hist_res.data)
        self.assertTrue(hist_data['success'])
        self.assertGreaterEqual(len(hist_data['data']), 1)

    def test_real_nearby_hospitals_and_gps_sos(self):
        """Test live GPS geolocation, real hospital lookup with geodesic distances, and location-aware SOS"""
        user_id = 1
        # 1. Nearby real hospital query with coordinates (Noida Sector 62)
        hosp_res = self.app.get('/api/hospitals/nearby?lat=28.5355&lon=77.3910&limit=3')
        self.assertEqual(hosp_res.status_code, 200)
        hosp_data = json.loads(hosp_res.data)
        self.assertTrue(hosp_data['success'])
        self.assertIn('user_location', hosp_data)
        self.assertEqual(hosp_data['user_location']['latitude'], 28.5355)
        self.assertGreaterEqual(len(hosp_data['hospitals']), 1)
        closest_hosp = hosp_data['hospitals'][0]
        self.assertIn('name', closest_hosp)
        self.assertIn('distance_km', closest_hosp)
        self.assertIn('google_maps_directions_url', closest_hosp)
        self.assertIn('phone', closest_hosp)

        # 2. Location-aware SOS trigger
        loc_payload = {
            'user_id': user_id,
            'audio_transcript': 'Elder fell in the bathroom and cannot stand up',
            'emergency_type': 'Acute Fall & Trauma',
            'user_location': {
                'latitude': 28.5355,
                'longitude': 77.3910,
                'address': 'Sector 62, Noida, Uttar Pradesh',
                'accuracy': 12
            }
        }
        loc_sos_res = self.app.post('/api/sos/trigger', json=loc_payload)
        self.assertEqual(loc_sos_res.status_code, 200)
        sos_json = json.loads(loc_sos_res.data)
        self.assertTrue(sos_json['success'])
        self.assertIn('user_location', sos_json)
        self.assertEqual(sos_json['user_location']['latitude'], 28.5355)
        self.assertIn('google_maps_pin', sos_json['user_location'])
        self.assertGreaterEqual(len(sos_json['hospitals_alerted']), 1)
        self.assertIn('ambulance_services', sos_json)
        self.assertGreaterEqual(len(sos_json['ambulance_services']), 1)

    def test_emergency_sos_requires_voice_input(self):
        """Test that emergency SOS strictly requires voice input/audio transcript before triggering"""
        res_empty = self.app.post('/api/sos/trigger', json={
            'user_id': 1,
            'audio_transcript': '',
            'emergency_type': 'Acute Health Distress'
        })
        self.assertEqual(res_empty.status_code, 400)
        data = json.loads(res_empty.data)
        self.assertFalse(data['success'])
        self.assertTrue(data.get('voice_required'))
        self.assertIn('voice input is mandatory', data['error'].lower())

        # Whitespace only should also fail
        res_space = self.app.post('/api/sos/trigger', json={
            'user_id': 1,
            'audio_transcript': '    '
        })
        self.assertEqual(res_space.status_code, 400)

    def test_problem_specific_bilingual_first_aid_triage(self):
        """Test problem-specific clinical triage for Stroke, Diabetes, and Seizure in Hindi & English"""
        # 1. Stroke / FAST
        stroke_res = self.app.post('/api/sos/trigger', json={
            'user_id': 1,
            'audio_transcript': 'Chehra tedha ho gaya hai bolne me dikkat ho rahi hai aur daaya haath sunn hai'
        })
        self.assertEqual(stroke_res.status_code, 200)
        s_data = json.loads(stroke_res.data)
        self.assertIn('Stroke', s_data['symptom_category'])
        self.assertIn('FAST', s_data['first_aid']['hindi'])
        self.assertIn('FAST', s_data['first_aid']['english'])
        self.assertGreater(len(s_data['first_aid']['actions_hindi']), 0)
        self.assertGreater(len(s_data['first_aid']['actions_english']), 0)

        # 2. Diabetic Hypoglycemia
        sugar_res = self.app.post('/api/sos/trigger', json={
            'user_id': 1,
            'audio_transcript': 'Sugar low ho gayi hai bohot kapkapi aur thanda pasina aa raha hai'
        })
        self.assertEqual(sugar_res.status_code, 200)
        sugar_data = json.loads(sugar_res.data)
        self.assertIn('Hypoglycemia', sugar_data['symptom_category'])
        self.assertIn('चीनी', sugar_data['first_aid']['hindi'])
        self.assertIn('glucose', sugar_data['first_aid']['english'].lower())

    def test_ambulance_contacts_and_20km_hospital_alerts(self):
        """Test verified ambulance helplines (108, 112, 102) and 20km hospital alert messaging"""
        hosp_res = self.app.get('/api/hospitals/nearby?lat=28.5355&lon=77.3910')
        self.assertEqual(hosp_res.status_code, 200)
        h_data = json.loads(hosp_res.data)
        self.assertIn('ambulance_services', h_data)
        amb_phones = [a['phone'] for a in h_data['ambulance_services']]
        self.assertIn('108', amb_phones)
        self.assertIn('112', amb_phones)
        self.assertIn('102', amb_phones)

        # Verify hospitals have message dispatch metadata and 20km calculation
        for h in h_data['hospitals']:
            self.assertIn('distance_km', h)
            self.assertIn('message_status', h)
            self.assertIn('ambulance_phone', h)
            self.assertTrue(h.get('within_20km', False))

    def test_gender_voice_assistant_inquiry(self):
        """Test gender voice audit question in Hindi & English, and gender entity extraction"""
        from backend.nlp_extractor import extract_clinical_entities_from_text

        # 1. Missing gender in input speech -> should prompt for gender
        res_missing = extract_clinical_entities_from_text("Meri umar 72 saal hai aur khana khud kha leta hu")
        self.assertIn("gender", res_missing["missing_fields"])
        self.assertEqual(res_missing["checklist"]["gender"]["status"], "missing")
        self.assertIn("Purush (Male) ya Mahila (Female)", res_missing["checklist"]["gender"]["question_hi"])
        self.assertIn("Male or Female", res_missing["checklist"]["gender"]["question_en"])

        # 2. Gender provided in Hindi speech (mahila)
        res_female = extract_clinical_entities_from_text("Main ek 75 saal ki mahila hu, chalne me sahara chahiye")
        self.assertEqual(res_female["extracted"]["gender"], "F")
        self.assertEqual(res_female["checklist"]["gender"]["status"], "provided")

        # 3. Gender provided in English speech (male / purush)
        res_male = extract_clinical_entities_from_text("I am a 78 year old purush, independent in eating and bathing")
        self.assertEqual(res_male["extracted"]["gender"], "M")
        self.assertEqual(res_male["checklist"]["gender"]["status"], "provided")

    def test_admin_unique_users_and_dossier_telemetry(self):
        """Test that Admin portal deduplicates users (1 row per email), excludes providers, and returns full clinical dossier"""
        # 1. Admin overview contains ML accuracy & risk distribution telemetry
        ov_res = self.app.get('/api/admin/overview')
        self.assertEqual(ov_res.status_code, 200)
        ov_data = json.loads(ov_res.data)
        self.assertTrue(ov_data['success'])
        self.assertEqual(ov_data['data']['ml_accuracy_pct'], 94.2)
        self.assertEqual(ov_data['data']['ml_f1_score'], 0.931)
        self.assertIn('total_users', ov_data['data'])
        self.assertIn('total_assessments', ov_data['data'])

        # 2. Users directory is deduplicated by email and excludes provider accounts
        users_res = self.app.get('/api/admin/users')
        self.assertEqual(users_res.status_code, 200)
        users_data = json.loads(users_res.data)
        self.assertTrue(users_data['success'])
        emails = [u['email'].lower() for u in users_data['data']]
        # Must be strictly unique emails (1 user per email)
        self.assertEqual(len(emails), len(set(emails)))
        # No provider accounts present
        roles = [u['role'] for u in users_data['data']]
        self.assertNotIn('provider', roles)

        # 3. Comprehensive Clinical Dossier for a user
        first_user_id = users_data['data'][0]['id']
        dossier_res = self.app.get(f'/api/admin/user/{first_user_id}/dossier')
        self.assertEqual(dossier_res.status_code, 200)
        dossier_data = json.loads(dossier_res.data)
        self.assertTrue(dossier_data['success'])
        self.assertIn('user', dossier_data)
        self.assertIn('assessments', dossier_data)
        self.assertIn('total_assessments', dossier_data)
        self.assertIn('emergency_sos_logs', dossier_data)
        self.assertEqual(dossier_data['user']['id'], first_user_id)

    def test_7_day_cycle_proof_update_and_summary(self):
        """Test that user can update 7-day tracking multiple times idempotently without database error"""
        user_id = 1

        # 1. First submission of Day 1 proof
        payload_1 = {
            "user_id": user_id,
            "day_number": 1,
            "completed_task_ids": ["d1_t1"],
            "proof_type": "text",
            "proof_content": "Morning pelvic tilts completed.",
            "pain_level": 4.0,
            "vitality_score": 4,
            "mobility_comfort": "Smooth and steady"
        }
        res_1 = self.app.post('/api/cycle/daily-log', json=payload_1)
        self.assertEqual(res_1.status_code, 200)
        data_1 = json.loads(res_1.data)
        self.assertTrue(data_1['success'])
        self.assertEqual(data_1['data']['day_number'], 1)

        # 2. Subsequent UPDATE of Day 1 proof (must NOT fail UNIQUE constraint)
        payload_update = {
            "user_id": user_id,
            "day_number": 1,
            "completed_task_ids": ["d1_t1", "d1_t2"],
            "proof_type": "text",
            "proof_content": "Updated: Both pelvic tilts and diaphragmatic breathwork finished.",
            "pain_level": 3.2,
            "vitality_score": 5,
            "mobility_comfort": "Smooth and steady"
        }
        res_update = self.app.post('/api/cycle/daily-log', json=payload_update)
        self.assertEqual(res_update.status_code, 200)
        data_update = json.loads(res_update.data)
        self.assertTrue(data_update['success'])
        self.assertEqual(data_update['data']['pain_level'], 3.2)

        # 3. Verify Cycle Current summary returns both theme/title and id/task_id
        res_summary = self.app.get(f'/api/cycle/current?user_id={user_id}')
        self.assertEqual(res_summary.status_code, 200)
        sum_data = json.loads(res_summary.data)
        self.assertTrue(sum_data['success'])
        days = sum_data['data']['days']
        self.assertEqual(len(days), 7)

        day_1 = days[0]
        self.assertIn('title', day_1)
        self.assertIn('theme', day_1)
        self.assertTrue(day_1['is_completed'])
        self.assertIn('d1_t2', day_1['proof']['completed_task_ids'])

        # Check task fields compatibility
        first_task = day_1['tasks'][0]
        self.assertIn('id', first_task)
        self.assertIn('task_id', first_task)
        self.assertIn('name', first_task)
        self.assertIn('title', first_task)
        self.assertIn('duration', first_task)
        self.assertIn('instruction', first_task)

    def test_daily_activities_strictly_capped_to_3_to_4(self):
        """Test that condition activity recommendations strictly generate 3 to 4 activities per day"""
        from backend import database as db

        # Profile A: Multi-comorbid elder with knee pain, arthritis, hypertension, diabetes
        recs_a = db.generate_condition_activity_recommendations({
            'pain_present': 1, 'pain_location': 'Knee', 'pain_level': 6.0,
            'arthritis': 1, 'hypertension': 1, 'diabetes': 1,
            'walking': 1, 'moving': 1
        }, {'health_risk_category': 'Moderate'})
        self.assertGreaterEqual(len(recs_a), 3)
        self.assertLessEqual(len(recs_a), 4)

        # Profile B: Stroke, severe back pain, and respiratory disease
        recs_b = db.generate_condition_activity_recommendations({
            'pain_present': 1, 'pain_location': 'Back', 'pain_level': 7.0,
            'stroke': 1, 'respiratory_disease': 1,
            'walking': 0, 'moving': 0
        }, {'health_risk_category': 'High'})
        self.assertGreaterEqual(len(recs_b), 3)
        self.assertLessEqual(len(recs_b), 4)

        # Profile C: Healthy independent senior with no reported conditions
        recs_c = db.generate_condition_activity_recommendations({
            'pain_present': 0, 'pain_level': 0.0,
            'walking': 2, 'moving': 2
        }, {'health_risk_category': 'Low'})
        self.assertGreaterEqual(len(recs_c), 3)
        self.assertLessEqual(len(recs_c), 4)

    def test_emergency_sos_real_calls_and_sms_dispatch(self):
        """Test that emergency SOS trigger dispatches real native call, SMS, and WhatsApp intents to emergency kin"""
        res = self.app.post('/api/sos/trigger', json={
            'user_id': 1,
            'audio_transcript': 'Mujhe bohot tezz chest pain ho raha hai aur saans lene me dikkat ho rahi hai',
            'emergency_type': 'Acute Health Distress'
        })
        self.assertEqual(res.status_code, 200)
        data = json.loads(res.data)
        self.assertTrue(data['success'])

        # Primary contact details
        self.assertIn('primary_emergency_contact', data)
        primary = data['primary_emergency_contact']
        self.assertIsNotNone(primary)
        self.assertTrue(primary['direct_call_url'].startswith('tel:'))
        self.assertTrue(primary['direct_sms_url'].startswith('sms:'))
        self.assertTrue(primary['whatsapp_url'].startswith('https://api.whatsapp.com/send?phone='))
        self.assertIn('EMERGENCY SOS', primary['sms_message'])

        # Family notified list
        self.assertIn('family_notified', data)
        self.assertGreaterEqual(len(data['family_notified']), 1)
        for fm in data['family_notified']:
            self.assertTrue(fm['direct_call_url'].startswith('tel:'))
            self.assertTrue(fm['direct_sms_url'].startswith('sms:'))
            self.assertTrue(fm['whatsapp_url'].startswith('https://api.whatsapp.com/send?phone='))
            self.assertTrue(fm.get('call_dispatched'))
            self.assertTrue(fm.get('sms_dispatched'))

    def test_city_aware_hospital_detection_and_query(self):
        """Test city detection, supported cities endpoint, and city-specific hospital filtering"""
        # 1. Location detection endpoint
        loc_res = self.app.get('/api/location/detect')
        self.assertEqual(loc_res.status_code, 200)
        loc_data = json.loads(loc_res.data)
        self.assertTrue(loc_data['success'])
        self.assertIn('city', loc_data)
        self.assertIn('latitude', loc_data)
        self.assertIn('longitude', loc_data)

        # 2. Supported cities endpoint
        cities_res = self.app.get('/api/cities/supported')
        self.assertEqual(cities_res.status_code, 200)
        cities_data = json.loads(cities_res.data)
        self.assertTrue(cities_data['success'])
        city_names = [c['city'] for c in cities_data['cities']]
        self.assertIn('Mathura', city_names)
        self.assertIn('Meerut', city_names)
        self.assertIn('Lucknow', city_names)
        self.assertIn('Jaipur', city_names)

        # 3. Hospitals nearby with Mathura coordinates (user coordinates ~27.522, 77.656)
        mat_res = self.app.get('/api/hospitals/nearby?lat=27.52218&lon=77.65637')
        self.assertEqual(mat_res.status_code, 200)
        mat_data = json.loads(mat_res.data)
        self.assertTrue(mat_data['success'])
        self.assertEqual(mat_data['city'], 'Mathura')
        self.assertGreaterEqual(len(mat_data['hospitals']), 1)
        hosp_names_mat = [h['name'] for h in mat_data['hospitals']]
        self.assertTrue(any('Nayati' in name or 'Mathura' in name or 'KD Medical' in name for name in hosp_names_mat))
        # Ensure distance is close (<= 15 km)
        self.assertLessEqual(mat_data['hospitals'][0]['distance_km'], 15.0)

        # 4. Hospitals query explicitly for Lucknow
        luc_res = self.app.get('/api/hospitals/nearby?city=Lucknow')
        self.assertEqual(luc_res.status_code, 200)
        luc_data = json.loads(luc_res.data)
        self.assertTrue(luc_data['success'])
        self.assertEqual(luc_data['city'], 'Lucknow')
        hosp_names_luc = [h['name'] for h in luc_data['hospitals']]
        self.assertTrue(any('KGMU' in name or 'Medanta' in name or 'SGPGIMS' in name for name in hosp_names_luc))

        # 5. Emergency SOS trigger with city metadata
        sos_res = self.app.post('/api/sos/trigger', json={
            'user_id': 1,
            'audio_transcript': 'Mujhe Mathura me chakkar aa rahe hain aur gir gaya hu',
            'emergency_type': 'Acute Health Distress',
            'user_location': {
                'latitude': 27.52218,
                'longitude': 77.65637,
                'city': 'Mathura'
            }
        })
        self.assertEqual(sos_res.status_code, 200)
        sos_data = json.loads(sos_res.data)
        self.assertTrue(sos_data['success'])
        self.assertIn('hospitals_alerted', sos_data)
        self.assertGreaterEqual(len(sos_data['hospitals_alerted']), 1)
        top_hosp = sos_data['hospitals_alerted'][0]
        self.assertTrue(top_hosp['distance_km'] <= 15.0)
        self.assertEqual(top_hosp['city'], 'Mathura')

        # 6. Text-to-Speech audio streaming endpoint
        tts_res = self.app.get('/api/tts?text=Aap+aaram+se+baith+jayein&lang=hi')
        self.assertEqual(tts_res.status_code, 200)
        self.assertEqual(tts_res.headers.get('Content-Type'), 'audio/mpeg')
        self.assertGreater(len(tts_res.data), 1000)

    def test_voice_natural_adl_and_multiple_diseases_with_synonyms(self):
        """Test natural language voice ADL phrases and multi-disease extraction with synonyms"""
        # 1. Natural phrasing: 'mai khud naha sakta khud kha sakta hu'
        res1 = self.app.post('/api/audio/extract-form', json={
            'transcript': 'mai khud naha sakta khud kha sakta hu',
            'language': 'hi-IN'
        })
        self.assertEqual(res1.status_code, 200)
        data1 = json.loads(res1.data)
        self.assertTrue(data1['success'])
        self.assertEqual(data1['extracted'].get('eating'), 2)
        self.assertEqual(data1['extracted'].get('bathing'), 2)
        # Not ready yet because age, gender, pain, etc. are still missing
        self.assertFalse(data1['is_ready_for_assessment'])
        self.assertGreaterEqual(len(data1['missing_fields']), 1)
        self.assertIn('Lekin', data1['feedback']['hindi'])

        # 2. Multi-disease with everyday synonyms
        res2 = self.app.post('/api/audio/extract-form', json={
            'transcript': 'Mujhe sugar, blood pressure aur gathiya teeno ki dikkat hai aur saans phoolna bhi rehta hai',
            'language': 'hi-IN'
        })
        self.assertEqual(res2.status_code, 200)
        data2 = json.loads(res2.data)
        self.assertTrue(data2['success'])
        ext2 = data2['extracted']
        self.assertEqual(ext2.get('diabetes'), 1)
        self.assertEqual(ext2.get('hypertension'), 1)
        self.assertEqual(ext2.get('arthritis'), 1)
        self.assertEqual(ext2.get('respiratory_disease'), 1)
        self.assertTrue(ext2.get('disease_status_provided'))

        # 2b. Exact user case: 'maine kaha meri umar 70 saal h' and Devanagari speech
        res_age1 = self.app.post('/api/audio/extract-form', json={
            'transcript': 'maine kaha meri umar 70 saal h',
            'language': 'hi-IN'
        })
        self.assertEqual(res_age1.status_code, 200)
        data_age1 = json.loads(res_age1.data)
        self.assertTrue(data_age1['success'])
        self.assertEqual(data_age1['extracted'].get('age'), 70)
        self.assertEqual(data_age1['checklist']['age']['status'], 'provided')
        self.assertEqual(data_age1['checklist']['age']['value'], 70)

        # Devanagari Web Speech recognition variations
        res_age2 = self.app.post('/api/audio/extract-form', json={
            'transcript': 'मेरी उम्र 70 साल है',
            'language': 'hi-IN'
        })
        self.assertEqual(res_age2.status_code, 200)
        data_age2 = json.loads(res_age2.data)
        self.assertEqual(data_age2['extracted'].get('age'), 70)

        res_age3 = self.app.post('/api/audio/extract-form', json={
            'transcript': 'मेरी उम्र 70 है',
            'language': 'hi-IN'
        })
        self.assertEqual(res_age3.status_code, 200)
        data_age3 = json.loads(res_age3.data)
        self.assertEqual(data_age3['extracted'].get('age'), 70)

        res_age4 = self.app.post('/api/audio/extract-form', json={
            'transcript': 'सत्तर साल',
            'language': 'hi-IN'
        })
        self.assertEqual(res_age4.status_code, 200)
        data_age4 = json.loads(res_age4.data)
        self.assertEqual(data_age4['extracted'].get('age'), 70)

        # 2c. Transferring (Uthne-baithne), Mood, and Hearing tests
        res_mh = self.app.post('/api/audio/extract-form', json={
            'transcript': 'utne baithne me sahara chahiye, mood theek hai, aur sunne me dikkat hai',
            'language': 'hi-IN'
        })
        self.assertEqual(res_mh.status_code, 200)
        data_mh = json.loads(res_mh.data)
        self.assertEqual(data_mh['extracted'].get('moving'), 1)
        self.assertEqual(data_mh['extracted'].get('depression_score'), 0.0)
        self.assertEqual(data_mh['extracted'].get('hearing_impairment'), 1)
        self.assertEqual(data_mh['checklist']['moving']['status'], 'provided')
        self.assertEqual(data_mh['checklist']['mood']['status'], 'provided')
        self.assertEqual(data_mh['checklist']['hearing']['status'], 'provided')

        # Normal hearing test
        res_hnorm = self.app.post('/api/audio/extract-form', json={
            'transcript': 'sunne me koi dikkat nahi hai aur bistar se khud uth jata hu',
            'language': 'hi-IN'
        })
        self.assertEqual(res_hnorm.status_code, 200)
        data_hnorm = json.loads(res_hnorm.data)
        self.assertEqual(data_hnorm['extracted'].get('hearing_impairment'), 0)
        self.assertEqual(data_hnorm['extracted'].get('moving'), 2)

        # 2d. Simultaneous multi-input voice extraction in one shot
        multi_transcript = (
            'Meri umar 70 saal hai, purush hu, wazan 65 kg, lambai 165 cm, mujhe sugar aur bp hai, '
            'khana khud kha leta hu, nahane me madad lagti hai, kapde me madad chahiye, '
            'toilet khud chala jata hu, uthne me sahara lagta hai, chalne me sahara lagta hai, '
            'mood theek hai, sunne me dikkat hai, 2 dawai leta hu, kamar me dard hai'
        )
        res_multi = self.app.post('/api/audio/extract-form', json={
            'transcript': multi_transcript,
            'language': 'hi-IN'
        })
        self.assertEqual(res_multi.status_code, 200)
        data_multi = json.loads(res_multi.data)
        self.assertTrue(data_multi['success'])
        self.assertTrue(data_multi['is_ready_for_assessment'])
        self.assertEqual(len(data_multi['missing_fields']), 0)
        ext_m = data_multi['extracted']
        self.assertEqual(ext_m.get('age'), 70)
        self.assertEqual(ext_m.get('gender'), 'M')
        self.assertEqual(ext_m.get('weight_kg'), 65.0)
        self.assertEqual(ext_m.get('height_cm'), 165.0)
        self.assertEqual(ext_m.get('diabetes'), 1)
        self.assertEqual(ext_m.get('hypertension'), 1)
        self.assertEqual(ext_m.get('eating'), 2)
        self.assertEqual(ext_m.get('bathing'), 1)
        self.assertEqual(ext_m.get('dressing'), 1)
        self.assertEqual(ext_m.get('toileting'), 2)
        self.assertEqual(ext_m.get('moving'), 1)
        self.assertEqual(ext_m.get('walking'), 1)
        self.assertEqual(ext_m.get('depression_score'), 0.0)
        self.assertEqual(ext_m.get('hearing_impairment'), 1)
        self.assertEqual(ext_m.get('medication_count'), 2)
        self.assertEqual(ext_m.get('pain_present'), 1)
        self.assertEqual(ext_m.get('pain_location'), 'Back')

        # 2e. Colloquial user phrases: 'mujhe sune mai koi dikkat nahi h' & 'm bed se khud ut sakti hu'
        res_colloquial = self.app.post('/api/audio/extract-form', json={
            'transcript': 'mujhe sune mai koi dikkat nahi h, m bed se khud ut sakti hu',
            'language': 'hi-IN'
        })
        self.assertEqual(res_colloquial.status_code, 200)
        data_colloquial = json.loads(res_colloquial.data)
        self.assertTrue(data_colloquial['success'])
        self.assertEqual(data_colloquial['extracted'].get('hearing_impairment'), 0)
        self.assertEqual(data_colloquial['extracted'].get('moving'), 2)
        self.assertNotIn('other_chronic_condition', data_colloquial['extracted'])
        self.assertEqual(data_colloquial['checklist']['hearing']['status'], 'provided')
        self.assertEqual(data_colloquial['checklist']['hearing']['value'], 'Normal')
        self.assertEqual(data_colloquial['checklist']['moving']['status'], 'provided')
        self.assertEqual(data_colloquial['checklist']['moving']['value'], 2)

        # 3. Assessment prediction auto-saves and appears in user assessment history
        pred_res = self.app.post('/api/predict', json={
            'user_id': 1,
            'age': 78,
            'gender': 'M',
            'weight_kg': 65.0,
            'height_cm': 168.0,
            'eating': 2,
            'bathing': 2,
            'dressing': 2,
            'toileting': 2,
            'moving': 2,
            'walking': 1,
            'pain_present': 0,
            'pain_level': 0.0,
            'medication_count': 3,
            'diabetes': 1,
            'hypertension': 1
        })
        self.assertEqual(pred_res.status_code, 200)
        pred_data = json.loads(pred_res.data)
        self.assertTrue(pred_data['success'])
        self.assertIsNotNone(pred_data.get('saved_assessment_id'))

        # Retrieve history
        hist_res = self.app.get('/api/user/assessments?user_id=1')
        self.assertEqual(hist_res.status_code, 200)
        hist_data = json.loads(hist_res.data)
        self.assertTrue(hist_data['success'])
        self.assertGreaterEqual(len(hist_data['data']), 1)

    def test_seven_day_cycle_completion_regeneration_and_history(self):
        """Test full 7-day cycle completion, history preservation, and regeneration from new assessment"""
        import random
        # 1. Register a fresh unique user for cycle isolation
        rnum = random.randint(10000000, 99999999)
        reg_res = self.app.post('/api/auth/register', json={
            'role': 'user',
            'full_name': f'Cycle Elder {rnum}',
            'email': f'cycle_{rnum}@gmail.com',
            'password': 'Password@123',
            'phone': f'98{rnum}',
            'age': 76,
            'gender': 'F',
            'blood_group': 'A+',
            'address': 'Elder Residency Lane'
        })
        self.assertEqual(reg_res.status_code, 200)
        u_data = json.loads(reg_res.data)
        user_id = u_data['user']['id']

        # 2. Get initial cycle
        cyc_res = self.app.get(f'/api/cycle/current?user_id={user_id}')
        self.assertEqual(cyc_res.status_code, 200)
        cyc_data = json.loads(cyc_res.data)['data']
        first_cycle_id = cyc_data['cycle_id']
        self.assertEqual(cyc_data['status'], 'Active')
        self.assertFalse(cyc_data.get('is_cycle_completed', False))

        # 3. Submit daily proofs for Days 1 through 7
        for day in range(1, 8):
            proof_res = self.app.post('/api/cycle/daily-log', json={
                'user_id': user_id,
                'day_number': day,
                'vitality_score': 8.0,
                'pain_score': 2.0,
                'task_completion_status': 'Verified',
                'clinical_notes': f'Day {day} routine fully performed with good response.',
                'completed_task_ids': [f't_{day}_1', f't_{day}_2'],
                'photo_proof_url': 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII='
            })
            self.assertEqual(proof_res.status_code, 200)

        # 4. Verify Cycle is now marked Completed
        cyc_summary = self.app.get(f'/api/cycle/current?user_id={user_id}')
        self.assertEqual(cyc_summary.status_code, 200)
        completed_data = json.loads(cyc_summary.data)['data']
        self.assertTrue(completed_data.get('is_cycle_completed', False))
        self.assertEqual(completed_data['status'], 'Completed')
        self.assertEqual(completed_data['completed_days_count'], 7)

        # 5. Verify Cycle History retains Cycle 1 with full stats
        hist_res = self.app.get(f'/api/cycle/history?user_id={user_id}')
        self.assertEqual(hist_res.status_code, 200)
        hist_data = json.loads(hist_res.data)
        self.assertTrue(hist_data['success'])
        self.assertGreaterEqual(len(hist_data['data']), 1)
        cycle1_hist = next((c for c in hist_data['data'] if c['id'] == first_cycle_id), None)
        self.assertIsNotNone(cycle1_hist)
        self.assertTrue(cycle1_hist['is_completed'])
        self.assertEqual(cycle1_hist['completed_days'], 7)
        self.assertGreaterEqual(cycle1_hist['adherence_rate'], 60.0)

        # 6. Post a new clinical assessment (elder improved: walking independent, lower pain)
        pred_res = self.app.post('/api/predict', json={
            'user_id': user_id,
            'age': 76,
            'gender': 'F',
            'weight_kg': 60.0,
            'height_cm': 160.0,
            'eating': 2,
            'bathing': 2,
            'dressing': 2,
            'toileting': 2,
            'moving': 2,
            'walking': 2,
            'pain_present': 1,
            'pain_level': 2.0,
            'medication_count': 1,
            'diabetes': 0,
            'hypertension': 1
        })
        self.assertEqual(pred_res.status_code, 200)

        # 7. Verify new active Cycle 2 is created based on the new assessment
        new_cyc_res = self.app.get(f'/api/cycle/current?user_id={user_id}')
        self.assertEqual(new_cyc_res.status_code, 200)
        new_cyc_data = json.loads(new_cyc_res.data)['data']
        second_cycle_id = new_cyc_data['cycle_id']
        self.assertNotEqual(first_cycle_id, second_cycle_id)
        self.assertEqual(new_cyc_data['status'], 'Active')
        self.assertFalse(new_cyc_data.get('is_cycle_completed', False))
        self.assertEqual(new_cyc_data.get('cycle_number', 2), 2)

        # 8. Load historical Cycle 1 via ?cycle_id= and verify historical proofs are preserved
        old_cyc_res = self.app.get(f'/api/cycle/current?user_id={user_id}&cycle_id={first_cycle_id}')
        self.assertEqual(old_cyc_res.status_code, 200)
        old_cyc_data = json.loads(old_cyc_res.data)['data']
        self.assertEqual(old_cyc_data['cycle_id'], first_cycle_id)
        self.assertEqual(old_cyc_data['completed_days_count'], 7)
        self.assertEqual(old_cyc_data['status'], 'Completed')

    def test_daily_task_compulsory_verification_proof(self):
        """Test strict requirement that at least 1 proof (written note, audio note, or pic) is mandatory for daily task completion"""
        import random
        rnum = random.randint(10000000, 99999999)
        reg_res = self.app.post('/api/auth/register', json={
            'role': 'user',
            'full_name': f'Proof User {rnum}',
            'email': f'proof_{rnum}@gmail.com',
            'password': 'Password@123',
            'phone': f'98{rnum}',
            'age': 71,
            'gender': 'M',
            'blood_group': 'B+',
            'address': 'Proof Lane'
        })
        self.assertEqual(reg_res.status_code, 200)
        user_id = json.loads(reg_res.data)['user']['id']

        # 1. Reject submission with NO proof (empty text, no audio, no photo)
        res_empty = self.app.post('/api/cycle/daily-log', json={
            'user_id': user_id,
            'day_number': 1,
            'completed_task_ids': ['t_1_1'],
            'proof_type': 'text',
            'proof_content': '',
            'audio_proof_url': '',
            'photo_proof_url': '',
            'pain_level': 3.0,
            'vitality_score': 4
        })
        self.assertEqual(res_empty.status_code, 400)
        data_empty = json.loads(res_empty.data)
        self.assertFalse(data_empty['success'])
        self.assertTrue(data_empty.get('proof_required', False))
        self.assertIn('verification proof', data_empty['error'].lower())

        # 2. Reject whitespace-only text proof
        res_spaces = self.app.post('/api/cycle/daily-log', json={
            'user_id': user_id,
            'day_number': 1,
            'completed_task_ids': ['t_1_1'],
            'proof_type': 'text',
            'proof_content': '    '
        })
        self.assertEqual(res_spaces.status_code, 400)

        # 3. Accept with Written Description
        res_written = self.app.post('/api/cycle/daily-log', json={
            'user_id': user_id,
            'day_number': 1,
            'completed_task_ids': ['t_1_1'],
            'proof_type': 'text',
            'proof_content': 'Aaj 15 min gentle knee stretch exercise poora kiya.',
            'pain_level': 3.0,
            'vitality_score': 4
        })
        self.assertEqual(res_written.status_code, 200)
        data_written = json.loads(res_written.data)
        self.assertTrue(data_written['success'])
        self.assertEqual(data_written['data']['proof_type'], 'text')

        # 4. Accept with Audio Voice Note
        res_audio = self.app.post('/api/cycle/daily-log', json={
            'user_id': user_id,
            'day_number': 2,
            'completed_task_ids': ['t_2_1'],
            'proof_type': 'audio',
            'audio_proof_url': 'data:audio/webm;base64,GkXfo59ChoEBQveBAULygQRC84EIQoKEd2VibUKHgQRChYECGFOAZwEAAAAAAA...',
            'proof_content': 'Voice note proof recorded',
            'pain_level': 2.5,
            'vitality_score': 4
        })
        self.assertEqual(res_audio.status_code, 200)
        data_audio = json.loads(res_audio.data)
        self.assertTrue(data_audio['success'])
        self.assertEqual(data_audio['data']['proof_type'], 'audio')
        self.assertTrue(data_audio['data']['audio_proof_url'].startswith('data:audio/'))

        # 5. Accept with Photo Upload
        res_photo = self.app.post('/api/cycle/daily-log', json={
            'user_id': user_id,
            'day_number': 3,
            'completed_task_ids': ['t_3_1'],
            'proof_type': 'photo',
            'photo_proof_url': 'data:image/jpeg;base64,/9j/4AAQSkZJRgABAQEASABIAAD...',
            'proof_content': 'Photo of morning walk steps verified',
            'pain_level': 2.0,
            'vitality_score': 5
        })
        self.assertEqual(res_photo.status_code, 200)
        data_photo = json.loads(res_photo.data)
        self.assertTrue(data_photo['success'])
        self.assertEqual(data_photo['data']['proof_type'], 'photo')
        self.assertTrue(data_photo['data']['photo_proof_url'].startswith('data:image/'))

    def test_forgot_password_otp_and_reset_flow(self):
        """Test Forgot Password OTP generation, timezone safety, and password reset."""
        # 1. Request OTP using email
        res1 = self.app.post('/api/auth/forgot-password', json={'email': 'user@eldercair.in'})
        self.assertEqual(res1.status_code, 200)
        d1 = json.loads(res1.data)
        self.assertTrue(d1['success'])
        self.assertTrue(len(d1['otp_code']) == 6)
        self.assertEqual(d1['email'], 'user@eldercair.in')

        # 2. Request OTP using 10-digit phone
        res_phone = self.app.post('/api/auth/forgot-password', json={'identifier': '9876543210'})
        self.assertEqual(res_phone.status_code, 200)
        d_phone = json.loads(res_phone.data)
        self.assertTrue(d_phone['success'])
        self.assertEqual(d_phone['email'], 'user@eldercair.in')

        # 3. Request OTP using alias domain
        res_alias = self.app.post('/api/auth/forgot-password', json={'identifier': 'user@elderhealth.ai'})
        self.assertEqual(res_alias.status_code, 200)
        d_alias = json.loads(res_alias.data)
        self.assertTrue(d_alias['success'])
        self.assertEqual(d_alias['email'], 'user@eldercair.in')

        # 4. Verify OTP and Reset Password (tests datetime timezone comparison safety)
        otp = d_alias['otp_code']
        res_reset = self.app.post('/api/auth/reset-password', json={
            'email': 'user@eldercair.in',
            'otp': otp,
            'new_password': 'User@Reset123'
        })
        self.assertEqual(res_reset.status_code, 200)
        d_reset = json.loads(res_reset.data)
        self.assertTrue(d_reset['success'])

        # 5. Verify sign-in with newly reset password
        res_login = self.app.post('/api/auth/login', json={
            'email': 'user@eldercair.in',
            'password': 'User@Reset123',
            'role': 'user'
        })
        self.assertEqual(res_login.status_code, 200)
        d_login = json.loads(res_login.data)
        self.assertTrue(d_login['success'])

        # 6. Re-seed default password User@123
        otp_new, _ = db.create_otp_for_email('user@eldercair.in')
        db.verify_and_reset_password('user@eldercair.in', otp_new, 'User@123')

    def test_assessment_trajectory_multi_line_history(self):
        """Test that user assessments return ADL score, pain level, and health index for trajectory chart."""
        res = self.app.get('/api/user/assessments?user_id=1')
        self.assertEqual(res.status_code, 200)
        data = json.loads(res.data)
        self.assertTrue(data['success'])
        records = data.get('data', [])
        self.assertGreater(len(records), 0)

        # Verify attributes necessary for multi-line ADL / Pain / Health Score graph
        first = records[0]
        self.assertIn('adl_score', first)
        self.assertIn('health_score', first)
        self.assertIn('created_at', first)
        self.assertIn('risk_category', first)
        self.assertIn('assessment_data', first)
        self.assertIn('pain_level', first['assessment_data'])

    def test_fifteen_compulsory_clinical_validations_readiness(self):
        """Test that final assessment requires all 15 compulsory clinical validations (including weight and height)."""
        from backend.nlp_extractor import extract_clinical_entities_from_text, CORE_CLINICAL_FIELDS

        # 1. Verify that CORE_CLINICAL_FIELDS contains exactly 15 compulsory items
        self.assertEqual(len(CORE_CLINICAL_FIELDS), 15)
        self.assertIn("weight", CORE_CLINICAL_FIELDS)
        self.assertIn("height", CORE_CLINICAL_FIELDS)

        # 2. 13 dimensions provided, but missing weight and height -> Not ready
        text_13_only = (
            "Main ek 75 saal ka purush hu, koi bimari nahi hai, koi dard nahi hai, zero dawai leta hu, "
            "mood theek hai, sunai theek deta hai, khana khud kha leta hu, toilet khud jata hu, "
            "nahana khud kar leta hu, kapde khud pehan leta hu, bistar se khud uth jata hu, aur bina sahare chal leta hu."
        )
        res_13 = extract_clinical_entities_from_text(text_13_only)
        self.assertFalse(res_13["is_ready_for_assessment"])
        self.assertIn("weight", res_13["missing_fields"])
        self.assertIn("height", res_13["missing_fields"])
        self.assertEqual(res_13["checklist"]["weight"]["status"], "missing")
        self.assertEqual(res_13["checklist"]["height"]["status"], "missing")

        # 3. Add weight only (14 items provided, height missing) -> Still not ready
        text_14 = text_13_only + " Wazan 70 kilo hai."
        res_14 = extract_clinical_entities_from_text(text_14)
        self.assertFalse(res_14["is_ready_for_assessment"])
        self.assertEqual(res_14["checklist"]["weight"]["status"], "provided")
        self.assertIn("height", res_14["missing_fields"])
        self.assertNotIn("weight", res_14["missing_fields"])

        # 4. Add height too (All 15 items provided) -> Ready!
        text_15 = text_14 + " Lambai 170 centimeter hai."
        res_15 = extract_clinical_entities_from_text(text_15)
        self.assertTrue(res_15["is_ready_for_assessment"])
        self.assertEqual(len(res_15["missing_fields"]), 0)
        self.assertEqual(res_15["checklist"]["weight"]["status"], "provided")
        self.assertEqual(res_15["checklist"]["height"]["status"], "provided")
        self.assertEqual(res_15["extracted"]["weight_kg"], 70.0)
        self.assertEqual(res_15["extracted"]["height_cm"], 170.0)

        # 5. Form prior_state with all 15 fields complete
        prior_state_15 = {
            "age": 75, "gender": "M", "weight_kg": 68.0, "height_cm": 165.0,
            "chronic_conditions_none": True, "eating": 2, "toileting": 2,
            "bathing": 2, "dressing": 2, "moving": 2, "walking": 2,
            "pain_present": 0, "medication_count": 0, "depression_score": 0,
            "hearing_impairment": 0
        }
        res_ps = extract_clinical_entities_from_text("", prior_state=prior_state_15)
        self.assertTrue(res_ps["is_ready_for_assessment"])
        self.assertEqual(len(res_ps["missing_fields"]), 0)

        # 6. Verify 15-of-15 One-Click preset phrase extracts all 15 dimensions without any missing field
        preset_phrase = "Main ek 75 saal ka purush hu, wazan 68 kilo hai, lambai 168 centimeter hai, koi bimari nahi hai, koi dard nahi hai, zero dawai leta hu, mood theek hai, sunai theek deta hai, khana khud kha leta hu, toilet khud jata hu, nahana khud kar leta hu, kapde khud pehan leta hu, bistar se khud uth jata hu, aur bina sahare chal leta hu."
        res_preset = extract_clinical_entities_from_text(preset_phrase)
        self.assertTrue(res_preset["is_ready_for_assessment"])
        self.assertEqual(len(res_preset["missing_fields"]), 0)
        for field in CORE_CLINICAL_FIELDS:
            self.assertEqual(res_preset["checklist"][field]["status"], "provided", f"Field {field} should be provided in 15 of 15 preset")

    def test_elder_sugar_heart_rate_bp_tracker(self):
        """Test Sugar, Heart Rate & Blood Pressure tracker CRUD, clinical classification, alerts, and dossier sync"""
        import random
        rnum = random.randint(10000, 99999)

        # Register a dedicated elder user for isolated testing
        reg_res = self.app.post('/api/auth/register', json={
            'role': 'user',
            'full_name': f'Tracker Elder {rnum}',
            'email': f'tracker_{rnum}@gmail.com',
            'password': 'Password@123',
            'phone': f'98440{rnum}',
            'age': 78,
            'gender': 'M'
        })
        self.assertEqual(reg_res.status_code, 200)
        uid = json.loads(reg_res.data)['user']['id']

        # 1. Invalid inputs should be rejected cleanly
        empty_res = self.app.post('/api/vitals/tracker', json={'user_id': uid})
        self.assertEqual(empty_res.status_code, 400)

        bad_bp_res = self.app.post('/api/vitals/tracker', json={
            'user_id': uid, 'systolic_bp': 80, 'diastolic_bp': 95
        })
        self.assertEqual(bad_bp_res.status_code, 400)

        # 2. Log Normal Sugar, Heart Rate & BP reading
        normal_res = self.app.post('/api/vitals/tracker', json={
            'user_id': uid,
            'sugar_mg_dl': 94,
            'sugar_context': 'Fasting',
            'heart_rate_bpm': 72,
            'systolic_bp': 118,
            'diastolic_bp': 76,
            'notes': 'Morning reading before breakfast'
        })
        self.assertEqual(normal_res.status_code, 200)
        normal_data = json.loads(normal_res.data)
        self.assertTrue(normal_data['success'])
        self.assertEqual(normal_data['data']['sugar_status'], 'Normal')
        self.assertEqual(normal_data['data']['hr_status'], 'Normal')
        self.assertEqual(normal_data['data']['bp_status'], 'Normal')
        self.assertEqual(normal_data['data']['overall_alert_level'], 'Normal')
        normal_id = normal_data['data']['id']

        # 3. Log Critical Hypoglycemia + Hypertensive Crisis + Low Pulse
        crit_res = self.app.post('/api/vitals/tracker', json={
            'user_id': uid,
            'sugar_mg_dl': 62,
            'sugar_context': 'Fasting',
            'heart_rate_bpm': 46,
            'systolic_bp': 185,
            'diastolic_bp': 122,
            'notes': 'Feeling shaky and dizzy'
        })
        self.assertEqual(crit_res.status_code, 200)
        crit_data = json.loads(crit_res.data)
        self.assertEqual(crit_data['data']['sugar_status'], 'Low (Hypoglycemia)')
        self.assertEqual(crit_data['data']['hr_status'], 'Critical Low (Bradycardia)')
        self.assertEqual(crit_data['data']['bp_status'], 'Hypertensive Crisis')
        self.assertEqual(crit_data['data']['overall_alert_level'], 'Critical')
        self.assertGreaterEqual(len(crit_data['guidance']), 3)
        crit_id = crit_data['data']['id']

        # 4. Log partial reading (only Post-Meal Sugar)
        partial_res = self.app.post('/api/vitals/tracker', json={
            'user_id': uid,
            'sugar_mg_dl': 135,
            'sugar_context': 'Post-Meal (PP)'
        })
        self.assertEqual(partial_res.status_code, 200)
        partial_data = json.loads(partial_res.data)
        self.assertEqual(partial_data['data']['sugar_status'], 'Normal')
        self.assertIsNone(partial_data['data']['heart_rate_bpm'])
        self.assertIsNone(partial_data['data']['systolic_bp'])

        # 5. Fetch tracker summary and chart data
        get_res = self.app.get(f'/api/vitals/tracker?user_id={uid}&days=30')
        self.assertEqual(get_res.status_code, 200)
        get_data = json.loads(get_res.data)['data']
        self.assertEqual(get_data['summary']['total_readings'], 3)
        self.assertEqual(get_data['summary']['critical_readings'], 1)
        self.assertEqual(len(get_data['chart']['labels']), 3)

        # 6. Verify dossier includes vitals_logs
        dossier_res = self.app.get(f'/api/admin/user/{uid}/dossier')
        self.assertEqual(dossier_res.status_code, 200)
        dossier_data = json.loads(dossier_res.data)
        self.assertIn('vitals_logs', dossier_data)
        self.assertEqual(len(dossier_data['vitals_logs']), 3)

        # 7. Delete reading scoped to user
        wrong_del = self.app.delete(f'/api/vitals/tracker/{crit_id}?user_id={uid + 99999}')
        self.assertEqual(wrong_del.status_code, 404)

        del_res = self.app.delete(f'/api/vitals/tracker/{crit_id}?user_id={uid}')
        self.assertEqual(del_res.status_code, 200)

        get_after = json.loads(self.app.get(f'/api/vitals/tracker?user_id={uid}&days=30').data)['data']
        self.assertEqual(get_after['summary']['total_readings'], 2)

        # 8. Verify frontend serves vitals tracker section and script
        idx_res = self.app.get('/')
        self.assertEqual(idx_res.status_code, 200)
        html_body = idx_res.data.decode('utf-8', errors='ignore')
        self.assertIn('id="vitals-tracker-tab"', html_body)
        self.assertIn('js/vitals_tracker.js', html_body)

if __name__ == "__main__":
    unittest.main()




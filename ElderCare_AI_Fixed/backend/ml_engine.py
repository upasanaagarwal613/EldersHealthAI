"""
Elder Health Risk & Care Requirement Assessment AI Inference Engine
Powered by Scikit-Learn models trained on Clinical Elder Health Dataset
with Binary Dependency Encoding (0: Independent, 1: Dependent).
"""

import os
import json
import joblib
import numpy as np
import pandas as pd

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
ARTIFACTS_DIR = os.path.join(BASE_DIR, "artifacts")
DATA_PATH = os.path.join(BASE_DIR, "..", "data", "elder_health_data.csv")

class ElderHealthEngine:
    def __init__(self):
        self.risk_model = None
        self.care_model = None
        self.score_model = None
        self.encoders = {}
        self.metadata = {}
        self.df_dataset = None
        self.load_artifacts()

    def load_artifacts(self):
        try:
            if os.path.exists(DATA_PATH):
                self.df_dataset = pd.read_csv(DATA_PATH)
                # Ensure alias columns exist in memory
                if 'dependency_status' in self.df_dataset.columns and 'adl_status' not in self.df_dataset.columns:
                    self.df_dataset['adl_status'] = self.df_dataset['dependency_status'].map({0: 'Independent', 1: 'Dependent'})
                if 'health_score' in self.df_dataset.columns and 'health_status_score_proxy' not in self.df_dataset.columns:
                    self.df_dataset['health_status_score_proxy'] = self.df_dataset['health_score']
                if 'health_risk_category' in self.df_dataset.columns and 'health_risk_category_proxy' not in self.df_dataset.columns:
                    self.df_dataset['health_risk_category_proxy'] = self.df_dataset['health_risk_category']
                if 'care_requirement' in self.df_dataset.columns and 'care_requirement_proxy' not in self.df_dataset.columns:
                    self.df_dataset['care_requirement_proxy'] = self.df_dataset['care_requirement']
        except Exception as e:
            print(f"Error loading dataset: {e}")

        risk_path = os.path.join(ARTIFACTS_DIR, "risk_classifier.joblib")
        care_path = os.path.join(ARTIFACTS_DIR, "care_classifier.joblib")
        score_path = os.path.join(ARTIFACTS_DIR, "score_regressor.joblib")
        enc_path = os.path.join(ARTIFACTS_DIR, "encoders.json")
        meta_path = os.path.join(ARTIFACTS_DIR, "model_metadata.json")

        try:
            if os.path.exists(risk_path):
                self.risk_model = joblib.load(risk_path)
        except Exception as e:
            print(f"Error loading risk model: {e}")

        try:
            if os.path.exists(care_path):
                self.care_model = joblib.load(care_path)
        except Exception as e:
            print(f"Error loading care model: {e}")

        try:
            if os.path.exists(score_path):
                self.score_model = joblib.load(score_path)
        except Exception as e:
            print(f"Error loading score model: {e}")

        try:
            if os.path.exists(enc_path):
                with open(enc_path, "r", encoding="utf-8") as f:
                    self.encoders = json.load(f)
        except Exception as e:
            print(f"Error loading encoders: {e}")

        try:
            if os.path.exists(meta_path):
                with open(meta_path, "r", encoding="utf-8") as f:
                    self.metadata = json.load(f)
        except Exception as e:
            print(f"Error loading metadata: {e}")

    @staticmethod
    def _parse_adl_val(val, default=0):
        """
        Parses input into binary dependency:
        1 = Dependent (needs help/assistance)
        0 = Independent (can do self)
        Supports:
          - 1, '1', 'dependent', 'fully dependent', 'partially dependent' -> 1
          - 0, '0', 2, '2', 'independent' -> 0
        """
        if val is None:
            return default
        if isinstance(val, (int, float)):
            v = int(val)
            if v == 1:
                return 1
            if v == 2 or v == 0:
                return 0
            return 1 if v > 0 else 0
        if isinstance(val, str):
            s = val.strip().lower()
            if "indep" in s or s == "0" or s == "2":
                return 0
            if "dep" in s or "help" in s or "assist" in s or s == "1":
                return 1
            return 0
        return default

    def calculate_adl(self, eating, bathing, dressing, toileting, moving, walking):
        """
        ADL Scoring on Binary Dependency Model (Dataset Standard):
        Each domain is 1 (Dependent) or 0 (Independent).
        num_dependent_activities = sum(eating, bathing, dressing, toileting, moving, walking)
        adl_score = round(((6 - num_dependent_activities) / 6.0) * 100, 2)
        dependency_status = 0 if num_dependent_activities == 0 else 1
        adl_status = 'Independent' if dependency_status == 0 else 'Dependent'
        """
        e = self._parse_adl_val(eating)
        b = self._parse_adl_val(bathing)
        d = self._parse_adl_val(dressing)
        t = self._parse_adl_val(toileting)
        m = self._parse_adl_val(moving)
        w = self._parse_adl_val(walking)

        num_dependent = e + b + d + t + m + w
        adl_score = round(((6 - num_dependent) / 6.0) * 100, 2)
        dependency_status = 0 if num_dependent == 0 else 1
        adl_status = "Independent" if dependency_status == 0 else "Dependent"

        return adl_score, adl_status, num_dependent

    def calculate_bmi(self, weight_kg, height_cm):
        try:
            w = float(weight_kg)
            h = float(height_cm) / 100.0
            if h <= 0:
                return 22.0, "Normal weight"
            bmi = round(w / (h * h), 2)
            if bmi < 18.5:
                cat = "Underweight"
            elif bmi < 25.0:
                cat = "Normal weight"
            elif bmi < 30.0:
                cat = "Overweight"
            else:
                cat = "Obese"
            return bmi, cat
        except Exception:
            return 22.0, "Normal weight"

    def predict(self, input_data):
        """
        Takes raw elder input dictionary and produces full clinical evaluation,
        ML risk prediction, care requirement tier, score, and personalized protocols.
        """
        # 1. Extract and compute inputs
        age = float(input_data.get('age', 75))
        gender = str(input_data.get('gender', 'F')).upper()
        weight_kg = float(input_data.get('weight_kg', 60.0))
        height_cm = float(input_data.get('height_cm', 160.0))

        eating = self._parse_adl_val(input_data.get('eating', 0))
        bathing = self._parse_adl_val(input_data.get('bathing', 0))
        dressing = self._parse_adl_val(input_data.get('dressing', 0))
        toileting = self._parse_adl_val(input_data.get('toileting', 0))
        moving = self._parse_adl_val(input_data.get('moving', 0))
        walking = self._parse_adl_val(input_data.get('walking', 0))

        adl_score, adl_status, num_dependent_activities = self.calculate_adl(eating, bathing, dressing, toileting, moving, walking)
        dependency_status = 0 if num_dependent_activities == 0 else 1
        adl_sum = num_dependent_activities

        bmi, bmi_category = self.calculate_bmi(weight_kg, height_cm)

        cognition_score = float(input_data.get('cognition_score', 75.0))
        hearing_impairment = int(input_data.get('hearing_impairment', 0))
        depression_score = float(input_data.get('depression_score', 4.0))
        mood_score = float(input_data.get('mood_score', depression_score))

        pain_present = int(input_data.get('pain_present', 1))
        pain_level = float(input_data.get('pain_level', 2.5 if pain_present else 0.0))
        pain_location = str(input_data.get('pain_location', 'Knee' if pain_present else 'No pain'))
        if not pain_present or pain_location.lower() in ('none', 'no pain', '', '0'):
            pain_location = 'No pain'

        # Comorbidities
        diabetes = int(input_data.get('diabetes', 0))
        hypertension = int(input_data.get('hypertension', 0))
        heart_disease = int(input_data.get('heart_disease', 0))
        arthritis = int(input_data.get('arthritis', 0))
        stroke = int(input_data.get('stroke', 0))
        respiratory_disease = int(input_data.get('respiratory_disease', 0))
        kidney_disease = int(input_data.get('kidney_disease', 0))
        other_chronic_condition = int(input_data.get('other_chronic_condition', 0))

        comorbidities_list = [diabetes, hypertension, heart_disease, arthritis, stroke, respiratory_disease, kidney_disease, other_chronic_condition]
        num_comorbidities = sum(comorbidities_list)
        health_condition_burden = num_comorbidities

        medication_count = int(input_data.get('medication_count', 3))
        polypharmacy_flag = 1 if medication_count >= 5 else 0

        # Encoding for ML model
        gender_enc = self.encoders.get('gender', {'F': 0, 'M': 1}).get(gender, 0)
        pain_loc_dict = self.encoders.get('pain_location', {'Back': 0, 'Knee': 1, 'Leg': 2, 'No pain': 3, 'Other': 4, 'Shoulder': 5})
        pain_loc_enc = pain_loc_dict.get(pain_location, pain_loc_dict.get('Other', 4))

        feature_cols = self.encoders.get('feature_cols', [
            'age', 'gender_encoded', 'weight_kg', 'height_cm', 'BMI',
            'eating', 'bathing', 'dressing', 'toileting', 'moving', 'walking',
            'num_dependent_activities', 'adl_score', 'dependency_status',
            'hearing_impairment', 'depression_score', 'pain_present', 'pain_level', 'pain_location_encoded',
            'num_comorbidities', 'diabetes', 'hypertension', 'heart_disease',
            'arthritis', 'stroke', 'respiratory_disease', 'kidney_disease',
            'other_chronic_condition', 'medication_count', 'polypharmacy_flag'
        ])

        feature_vector = [
            age, gender_enc, weight_kg, height_cm, bmi,
            eating, bathing, dressing, toileting, moving, walking,
            num_dependent_activities, adl_score, dependency_status,
            hearing_impairment, depression_score, pain_present, pain_level, pain_loc_enc,
            num_comorbidities, diabetes, hypertension, heart_disease,
            arthritis, stroke, respiratory_disease, kidney_disease,
            other_chronic_condition, medication_count, polypharmacy_flag
        ]

        df_input = pd.DataFrame([feature_vector], columns=feature_cols)

        # Predictions
        risk_classes = self.encoders.get('risk_classes', ['High', 'Low', 'Moderate'])
        care_classes = self.encoders.get('care_classes', [
            'Assistance with daily activities and regular monitoring',
            'Basic preventive care and routine monitoring',
            'High-level assistance and frequent monitoring'
        ])

        # Health Status Score Prediction
        if self.score_model:
            health_status_score = float(self.score_model.predict(df_input)[0])
        else:
            # Fallback clinical regression equation
            health_status_score = (
                59.17 + (0.30 * adl_score) - (1.71 * depression_score)
                - (2.48 * pain_level) - (3.86 * num_comorbidities) - (0.29 * age) + (0.33 * bmi)
            )
        health_status_score = round(max(0.0, min(100.0, health_status_score)), 1)

        # Health Risk Category Prediction
        if self.risk_model:
            risk_idx = int(self.risk_model.predict(df_input)[0])
            predicted_risk = risk_classes[risk_idx]
            risk_probs_raw = self.risk_model.predict_proba(df_input)[0]
            risk_probabilities = {cls_name: round(float(prob), 4) for cls_name, prob in zip(risk_classes, risk_probs_raw)}
        else:
            if health_status_score >= 70.0:
                predicted_risk = "Low"
            elif health_status_score >= 50.0:
                predicted_risk = "Moderate"
            else:
                predicted_risk = "High"
            risk_probabilities = {predicted_risk: 1.0}

        # Care Requirement Prediction
        if self.care_model:
            care_idx = int(self.care_model.predict(df_input)[0])
            predicted_care = care_classes[care_idx]
            care_probs_raw = self.care_model.predict_proba(df_input)[0]
            care_probabilities = {cls_name: round(float(prob), 4) for cls_name, prob in zip(care_classes, care_probs_raw)}
        else:
            if predicted_risk == "High" or adl_score < 40.0:
                predicted_care = "High-level assistance and frequent monitoring"
            elif predicted_risk == "Moderate" or adl_score < 80.0:
                predicted_care = "Assistance with daily activities and regular monitoring"
            else:
                predicted_care = "Basic preventive care and routine monitoring"
            care_probabilities = {predicted_care: 1.0}

        # Enforce Clinical Consistency between Risk Category and Care Requirement
        if predicted_risk == "Low":
            predicted_care = "Basic preventive care and routine monitoring"
        elif predicted_risk == "High":
            predicted_care = "High-level assistance and frequent monitoring"

        # Personalized Clinical Care Plan
        care_plan = self.generate_care_plan(
            risk_category=predicted_risk,
            care_requirement=predicted_care,
            adl_score=adl_score,
            adl_status=adl_status,
            eating=eating,
            bathing=bathing,
            dressing=dressing,
            toileting=toileting,
            moving=moving,
            walking=walking,
            cognition_score=cognition_score,
            depression_score=depression_score,
            pain_present=pain_present,
            pain_level=pain_level,
            pain_location=pain_location,
            num_comorbidities=num_comorbidities,
            polypharmacy_flag=polypharmacy_flag,
            stroke=stroke,
            heart_disease=heart_disease,
            diabetes=diabetes,
            hypertension=hypertension,
            hearing_impairment=hearing_impairment
        )

        # Standard Dataset Recommendations (Direct Clinical Protocol Matching)
        recs_list = []
        if eating == 1:
            recs_list.append("Mealtime assistance and feeding support")
        if bathing == 1:
            recs_list.append("Assisted bathing with safety aids (shower chair, grab bars)")
        if dressing == 1:
            recs_list.append("Help with dressing; adaptive clothing")
        if toileting == 1:
            recs_list.append("Toileting assistance and scheduled bathroom visits")
        if moving == 1 or walking == 1:
            recs_list.append("Physiotherapy and mobility aids (walker/wheelchair, transfer assistance)")
            recs_list.append("Fall-prevention measures and home/room safety check")
        if pain_level >= 4.0:
            recs_list.append("Pain assessment and management plan")
        if depression_score >= 8.0:
            recs_list.append("Mental-health screening, counselling and social engagement")
        if polypharmacy_flag == 1:
            recs_list.append("Pharmacist/doctor medication review (polypharmacy)")
        if bmi < 18.5 or bmi >= 30.0:
            recs_list.append("Dietitian consultation and weight management")
        if hearing_impairment == 1:
            recs_list.append("Audiology check and hearing-aid support")
        if num_comorbidities >= 3:
            recs_list.append("Regular monitoring of chronic conditions (BP, glucose, cardiac)")

        if not recs_list:
            recs_list.append("Routine health check-ups and healthy lifestyle maintenance")

        recommendations_string = "; ".join(recs_list)

        # Explainability & Risk Factor Attribution
        risk_drivers, protective_factors = self.compute_explainability(
            adl_score=adl_score,
            adl_status=adl_status,
            cognition_score=cognition_score,
            depression_score=depression_score,
            pain_level=pain_level,
            num_comorbidities=num_comorbidities,
            polypharmacy_flag=polypharmacy_flag,
            moving=moving,
            walking=walking,
            bmi=bmi,
            stroke=stroke,
            heart_disease=heart_disease,
            medication_count=medication_count
        )

        total_risk_force = sum(d.get("weight", 15) for d in risk_drivers)
        total_protective_force = abs(sum(p.get("weight", -15) for p in protective_factors))
        total_force_sum = total_risk_force + total_protective_force
        force_balance_ratio = round((total_protective_force / max(1, total_force_sum)) * 100)

        # Counterfactual What-If Simulations
        counterfactuals = []
        if pain_level >= 5.0:
            counterfactuals.append({
                "id": "cf_pain",
                "label": f"Relieve pain from {pain_level}/10 to ≤ 2.0 (Analgesic & Therapy)",
                "domain": "Pain Relief",
                "score_gain": 8.5,
                "projected_score": min(100.0, round(health_status_score + 8.5, 1)),
                "clinical_impact": "Accelerates rehab participation & improves restorative sleep."
            })
        if polypharmacy_flag == 1 or medication_count >= 5:
            counterfactuals.append({
                "id": "cf_polypharmacy",
                "label": f"Deprescribe high-risk medications from {medication_count} to < 5 drugs",
                "domain": "Pharmacology",
                "score_gain": 7.0,
                "projected_score": min(100.0, round(health_status_score + 7.0, 1)),
                "clinical_impact": "Significantly drops delirium, sedation, and orthostatic fall hazard."
            })
        if walking == 1 or moving == 1:
            counterfactuals.append({
                "id": "cf_mobility",
                "label": "Restore transfer/walking autonomy via targeted gait physical therapy",
                "domain": "Mobility",
                "score_gain": 12.0,
                "projected_score": min(100.0, round(health_status_score + 12.0, 1)),
                "clinical_impact": "Eliminates highest mechanical fall accelerator and dependency burden."
            })
        if depression_score >= 8.0:
            counterfactuals.append({
                "id": "cf_mood",
                "label": f"Alleviate depression symptoms (Score {depression_score} ➔ ≤ 4.0) via counseling",
                "domain": "Mental Health",
                "score_gain": 6.5,
                "projected_score": min(100.0, round(health_status_score + 6.5, 1)),
                "clinical_impact": "Improves appetite, daily motivation, and social interaction."
            })
        if not counterfactuals:
            counterfactuals.append({
                "id": "cf_wellness",
                "label": "Daily 30-min guided wellness routine & hydration maintenance",
                "domain": "Preventive Care",
                "score_gain": 4.0,
                "projected_score": min(100.0, round(health_status_score + 4.0, 1)),
                "clinical_impact": "Maintains optimum muscle tone and cardiovascular reserve."
            })

        # Radar chart dimensions (0-100 where 100 is best health / lowest risk)
        risk_radar_dimensions = {
            "ADL Functional Capacity": round(adl_score, 1),
            "Cognitive Acuity & Alertness": round(max(0.0, min(100.0, float(cognition_score))), 1),
            "Emotional & Mood Balance": round(max(0.0, 100.0 - (float(depression_score) * 6.67)), 1),
            "Comorbidity Resilience": round(max(0.0, 100.0 - (float(num_comorbidities) * 12.5)), 1),
            "Pain Comfort Index": round(max(0.0, 100.0 - (float(pain_level) * 10.0)), 1),
            "Pharmacological Safety": round(100.0 if polypharmacy_flag == 0 else max(20.0, 100.0 - (float(medication_count) * 10.0)), 1)
        }

        return {
            "predictions": {
                "health_risk_category": predicted_risk,
                "health_risk_probabilities": risk_probabilities,
                "risk_probabilities": risk_probabilities,
                "care_requirement": predicted_care,
                "care_requirement_probabilities": care_probabilities,
                "care_probabilities": care_probabilities,
                "health_status_score": health_status_score,
                "health_score": health_status_score
            },
            "explainability": {
                "top_risk_drivers": risk_drivers,
                "protective_factors": protective_factors,
                "risk_radar_dimensions": risk_radar_dimensions,
                "total_risk_force": total_risk_force,
                "total_protective_force": total_protective_force,
                "force_balance_ratio": force_balance_ratio,
                "counterfactuals": counterfactuals
            },
            "calculated_metrics": {
                "adl_score": adl_score,
                "adl_status": adl_status,
                "dependency_status": dependency_status,
                "num_dependent_activities": num_dependent_activities,
                "adl_sum": num_dependent_activities,
                "bmi": bmi,
                "bmi_category": bmi_category,
                "num_comorbidities": num_comorbidities,
                "polypharmacy_flag": polypharmacy_flag
            },
            "recommendations": recommendations_string,
            "care_plan": care_plan,
            "input_echo": {
                "age": age,
                "gender": gender,
                "weight_kg": weight_kg,
                "height_cm": height_cm,
                "eating": eating,
                "bathing": bathing,
                "dressing": dressing,
                "toileting": toileting,
                "moving": moving,
                "walking": walking,
                "depression_score": depression_score,
                "hearing_impairment": hearing_impairment,
                "pain_level": pain_level,
                "pain_location": pain_location,
                "medication_count": medication_count,
                "num_comorbidities": num_comorbidities
            }
        }

    def compute_explainability(self, adl_score, adl_status, cognition_score, depression_score, pain_level,
                               num_comorbidities, polypharmacy_flag, moving, walking, bmi, stroke, heart_disease,
                               medication_count=3):
        drivers = []
        protective = []

        # 1. ADL Mobility & Transfer
        if walking == 1 or moving == 1:
            drivers.append({
                "factor": "Mobility / Transfer Dependence",
                "impact": "High",
                "weight": 26,
                "domain": "Mobility",
                "icon": "fa-person-falling",
                "description": "Requires assistance to transfer or ambulate; heightened fall hazard and physical dependency.",
                "action_tip": "Install transfer grab-bars, bedside fall mat, and schedule gait physical therapy."
            })
        elif adl_score >= 80:
            protective.append({
                "factor": "High Functional Independence",
                "impact": "High",
                "weight": -25,
                "domain": "Mobility",
                "icon": "fa-person-walking",
                "description": f"ADL score of {adl_score}% reflects robust daily activity self-reliance.",
                "action_tip": "Maintain active daily routine and light resistance exercises."
            })

        # 2. Comorbidities
        if num_comorbidities >= 4:
            drivers.append({
                "factor": f"High Comorbidity Burden ({num_comorbidities} chronic conditions)",
                "impact": "High",
                "weight": 24,
                "domain": "Chronic Disease",
                "icon": "fa-shield-heart",
                "description": "Multiple simultaneous chronic diseases accelerate frailty and hospital readmissions.",
                "action_tip": "Establish multi-specialist care plan and bi-weekly vital surveillance."
            })
        elif num_comorbidities == 0:
            protective.append({
                "factor": "Zero Chronic Comorbidities",
                "impact": "High",
                "weight": -22,
                "domain": "Chronic Disease",
                "icon": "fa-shield-halved",
                "description": "No major chronic metabolic or cardiovascular diseases reported.",
                "action_tip": "Continue annual preventative wellness screenings."
            })
        elif num_comorbidities <= 2:
            protective.append({
                "factor": f"Manageable Comorbidity Load ({num_comorbidities} conditions)",
                "impact": "Medium",
                "weight": -12,
                "domain": "Chronic Disease",
                "icon": "fa-notes-medical",
                "description": "Low chronic disease footprint within standard geriatric manageable range.",
                "action_tip": "Routine monitoring of primary condition indicators."
            })

        # 3. Polypharmacy & Medication Load
        if polypharmacy_flag == 1 or medication_count >= 5:
            drivers.append({
                "factor": f"Polypharmacy Hazard ({medication_count} Prescriptions)",
                "impact": "High",
                "weight": 20,
                "domain": "Pharmacology",
                "icon": "fa-pills",
                "description": "Taking 5+ medications increases risk of drug-drug interactions, orthostatic hypotension, and delirium.",
                "action_tip": "Request clinical pharmacist medication review & deprescribing audit."
            })
        else:
            protective.append({
                "factor": f"Low Medication Burden ({medication_count} meds)",
                "impact": "Low",
                "weight": -14,
                "domain": "Pharmacology",
                "icon": "fa-prescription-bottle-medical",
                "description": "Manageable prescription count with low adverse drug event risk.",
                "action_tip": "Review prescriptions semi-annually with treating physician."
            })

        # 4. Pain Level & Musculoskeletal Comfort
        if pain_level >= 5.0:
            drivers.append({
                "factor": f"Severe Chronic Pain (Level {pain_level}/10)",
                "impact": "Medium",
                "weight": 18,
                "domain": "Pain Relief",
                "icon": "fa-heart-pulse",
                "description": "Elevated pain limits physical therapy engagement, impairs mobility, and disturbs sleep quality.",
                "action_tip": "Prescribe multi-modal pain protocol: topical analgesics, heat therapy, and gentle stretching."
            })
        elif pain_level == 0:
            protective.append({
                "factor": "Pain-Free Mobility Profile",
                "impact": "Medium",
                "weight": -15,
                "domain": "Pain Relief",
                "icon": "fa-face-smile",
                "description": "Zero active pain reported, allowing full participation in rehabilitation exercises.",
                "action_tip": "Maintain flexibility with daily stretching and joint health nutrition."
            })

        # 5. Cognitive Acuity
        if cognition_score < 60.0:
            drivers.append({
                "factor": f"Cognitive Vulnerability (Score {cognition_score}/100)",
                "impact": "High",
                "weight": 22,
                "domain": "Cognition",
                "icon": "fa-brain",
                "description": "Reduced cognitive orientation and memory clarity elevates confusion and medication errors.",
                "action_tip": "Institute structured daily schedules, medication pillbox organizer, and memory exercises."
            })
        elif cognition_score >= 80.0:
            protective.append({
                "factor": f"Intact Cognitive Acuity (Score {cognition_score}/100)",
                "impact": "High",
                "weight": -18,
                "domain": "Cognition",
                "icon": "fa-lightbulb",
                "description": "Sharp mental clarity and active decision-making capability protects self-care safety.",
                "action_tip": "Encourage social engagement, reading, and brain-stimulating hobbies."
            })

        # 6. Mood & Emotional State
        if depression_score >= 8.0:
            drivers.append({
                "factor": f"Depressive Symptoms / Low Mood (Score {depression_score}/15)",
                "impact": "Medium",
                "weight": 16,
                "domain": "Mental Health",
                "icon": "fa-face-frown",
                "description": f"Depression score ({depression_score}) highlights vulnerability to social withdrawal and appetite loss.",
                "action_tip": "Refer to geriatric counseling, enhance family interaction, and monitor nutrition."
            })
        elif depression_score <= 3.0:
            protective.append({
                "factor": "Positive Emotional Equilibrium",
                "impact": "Low",
                "weight": -10,
                "domain": "Mental Health",
                "icon": "fa-sun",
                "description": "Minimal depressive symptoms reported; high emotional resilience supports recovery.",
                "action_tip": "Sustain family bonding and community activities."
            })

        # 7. Stroke / Neurological Events
        if stroke == 1:
            drivers.append({
                "factor": "History of Cerebrovascular Stroke",
                "impact": "High",
                "weight": 25,
                "domain": "Neurology",
                "icon": "fa-triangle-exclamation",
                "description": "Prior cerebrovascular event elevates neurological vulnerability and secondary event risk.",
                "action_tip": "Secondary stroke prevention regimen: antiplatelet monitoring & BP maintenance."
            })

        # 8. Heart Disease
        if heart_disease == 1:
            drivers.append({
                "factor": "Cardiovascular Disease",
                "impact": "Medium",
                "weight": 18,
                "domain": "Cardiovascular",
                "icon": "fa-heart-circle-bolt",
                "description": "Active heart condition requires ongoing hemodynamic and fluid balance surveillance.",
                "action_tip": "Daily weight tracking, salt restriction, and monthly cardiology review."
            })

        # 9. BMI & Nutritional Frailty
        if bmi < 18.5:
            drivers.append({
                "factor": f"Geriatric Malnutrition / Underweight (BMI {bmi})",
                "impact": "Medium",
                "weight": 15,
                "domain": "Nutrition",
                "icon": "fa-weight-scale",
                "description": f"Low BMI ({bmi}) indicates potential sarcopenia (muscle loss) and heightened vulnerability.",
                "action_tip": "High-protein nutritional shakes, dietitian consultation, and strength training."
            })
        elif bmi > 32.0:
            drivers.append({
                "factor": f"Class II+ Obesity (BMI {bmi})",
                "impact": "Low",
                "weight": 10,
                "domain": "Nutrition",
                "icon": "fa-weight-scale",
                "description": f"Elevated BMI ({bmi}) contributes to joint load and cardiovascular strain.",
                "action_tip": "Low-impact pool exercises and portion-controlled nutrition."
            })
        elif 20.0 <= bmi <= 27.0:
            protective.append({
                "factor": f"Optimal Geriatric BMI ({bmi})",
                "impact": "Low",
                "weight": -8,
                "domain": "Nutrition",
                "icon": "fa-check",
                "description": "Healthy weight supporting muscular resilience and metabolic balance.",
                "action_tip": "Maintain balanced Mediterranean-style elder diet."
            })

        return drivers, protective

    def generate_care_plan(self, risk_category, care_requirement, adl_score, adl_status,
                           eating, bathing, dressing, toileting, moving, walking,
                           cognition_score, depression_score, pain_present, pain_level,
                           pain_location, num_comorbidities, polypharmacy_flag,
                           stroke, heart_disease, diabetes, hypertension, hearing_impairment):
        """
        Creates actionable geriatric care plan with 4 clinical tiers,
        surveillance schedules, and nursing action items.
        """
        if risk_category == "High":
            tier_code = "TIER-III"
            tier_badge = "Tier 3: Intensive Skilled Nursing"
            tier_color = "rose"
            monitoring_freq = "Daily clinical check-ins with continuous oversight"
            nurse_interval = "Bi-weekly nursing assessment & weekly vital profiling"
            fall_risk = "HIGH - Complete fall precaution protocol activated"
            caregiver_hours = "12 - 24 Hours/Day (High-Intensity Assistance)"
            caregiver_skill = "Skilled Registered Nurse (RN) / Certified Nursing Assistant (CNA)"
        elif risk_category == "Moderate":
            tier_code = "TIER-II"
            tier_badge = "Tier 2: Intermediate Assisted Support"
            tier_color = "amber"
            monitoring_freq = "Semi-weekly check-ins with daily task assistance"
            nurse_interval = "Monthly comprehensive clinical review"
            fall_risk = "MODERATE - Assistive devices and environmental scan recommended"
            caregiver_hours = "4 - 8 Hours/Day (Structured Daily Assistance)"
            caregiver_skill = "Certified Home Health Aide (CHHA) / Trained Family Caregiver"
        else:
            tier_code = "TIER-I"
            tier_badge = "Tier 1: Independent Wellness Maintenance"
            tier_color = "emerald"
            monitoring_freq = "Weekly routine check-ins and monthly wellness check"
            nurse_interval = "Quarterly preventative health review"
            fall_risk = "LOW - Standard safety precautions"
            caregiver_hours = "1 - 2 Hours/Day (Periodic Check-ins & Errands)"
            caregiver_skill = "Self-Directed / Family Supported"

        # Formulate clinical rationale
        rationale_parts = []
        if adl_status != "Independent":
            rationale_parts.append(f"ADL functional status '{adl_status}' (Score: {adl_score}%)")
        if pain_present and pain_level >= 3:
            rationale_parts.append(f"active {pain_location} pain (severity {pain_level}/10)")
        if num_comorbidities >= 2:
            rationale_parts.append(f"high comorbidity burden ({num_comorbidities} chronic conditions)")
        elif num_comorbidities == 1:
            rationale_parts.append("chronic condition management")
        if stroke or heart_disease:
            rationale_parts.append("elevated cardiovascular/neurological monitoring needs")
        if polypharmacy_flag:
            rationale_parts.append("polypharmacy regimen requiring strict adherence")

        if rationale_parts:
            clinical_rationale = f"Assigned to {tier_badge} based on {', '.join(rationale_parts)}. Care directives focus on preserving functional mobility, active pain relief, and preventing clinical decompensation."
        else:
            clinical_rationale = f"Assigned to {tier_badge} reflecting robust baseline capacity. Directives emphasize preventative wellness, circadian health, and periodic functional surveillance."

        # Vital targets
        vital_targets = {
            "blood_pressure": "< 130/80 mmHg" if (hypertension or heart_disease) else "< 135/85 mmHg",
            "fasting_glucose": "80 - 130 mg/dL (HbA1c < 7.5%)" if diabetes else "70 - 100 mg/dL",
            "pain_target": "Pain score ≤ 2.0/10 with daily therapeutic activities",
            "hydration_target": "1.8 - 2.2 Liters daily (unless fluid restricted)",
            "daily_mobility": "Minimum 20 - 30 minutes of supervised movement"
        }

        # Environmental safety checklist
        safety_checklist = [
            "Non-skid rubber grab bars in shower & beside toilet",
            "Automatic motion-sensor nightlights along bedroom-to-bathroom path",
            "Complete elimination of loose rugs, slippery runners, and electrical cords",
            "Supportive closed-heel indoor footwear with non-slip soles",
            "Clear, uncluttered 36-inch pathways for walker or cane transit"
        ]

        # Functional ADL Interventions (1 = Dependent)
        adl_protocols = []
        if eating == 1:
            adl_protocols.append("Nutrition Assistance: Provide meal setup, adaptive utensils, and swallowing/choking supervision.")
        if bathing == 1:
            adl_protocols.append("Bathing Support: Schedule shower chair use, grab bar installation, and standby caregiver assistance.")
        if dressing == 1:
            adl_protocols.append("Dressing Assistance: Assist with lower-body dressing, compression stockings, and slip-on footwear.")
        if toileting == 1:
            adl_protocols.append("Toileting & Continence: Implement scheduled voiding prompts every 2-3 hours and raised toilet seat.")
        if moving == 1 or walking == 1:
            adl_protocols.append("Transfer & Gait Safety: Utilize gait belt for bed-to-chair transfers; physical therapy evaluation for walker/cane.")

        if not adl_protocols:
            adl_protocols.append("Independent Maintenance: Encourage active daily living, daily 20-min walking routine, and light strength exercises.")

        # Clinical & Disease Management
        clinical_recs = []
        if diabetes:
            clinical_recs.append("Endocrine: Regular fasting blood glucose logs, HbA1c testing every 90 days, daily diabetic foot inspection.")
        if hypertension or heart_disease:
            clinical_recs.append("Cardiovascular: Daily resting blood pressure recording; monitor for bilateral ankle edema and dyspnea.")
        if stroke:
            clinical_recs.append("Neurological: Secondary stroke prevention regimen; speech and occupational therapy follow-up.")
        if polypharmacy_flag:
            clinical_recs.append("Pharmacotherapy: Clinical pharmacist medication reconciliation to eliminate anticholinergic cascade and sedative load.")
        if pain_present and pain_level >= 3.0:
            pl_low = pain_location.lower()
            if "head" in pl_low:
                clinical_recs.append(f"Cranial & Neurological Care ({pain_location} Pain {pain_level}/10): Daily BP check for hypertensive headache, screen for temporal arteritis/vision changes, cold compress, quiet environment, and physician medication review.")
            elif "neck" in pl_low or "cervical" in pl_low:
                clinical_recs.append(f"Cervical Spine Care ({pain_location} Pain {pain_level}/10): Gentle isometric neck stability exercises, ergonomic cervical support pillow, warm compress, and screening for cervical radiculopathy.")
            elif "chest" in pl_low:
                clinical_recs.append(f"Cardiopulmonary Safety Alert ({pain_location} Pain {pain_level}/10): Immediate clinical ECG evaluation to rule out cardiac/pleuritic etiology; monitor pulse oximetry, resting heart rate, and avoid strenuous exertion.")
            elif "stomach" in pl_low or "abdomen" in pl_low:
                clinical_recs.append(f"Gastrointestinal Evaluation ({pain_location} Pain {pain_level}/10): Abdominal assessment for tenderness/distension, dietary review (avoid NSAID gastropathy), hydration tracking, and clinical evaluation for ulcer or obstruction.")
            elif "back" in pl_low or "spine" in pl_low or "lumbar" in pl_low:
                clinical_recs.append(f"Lumbar Spine Care ({pain_location} Pain {pain_level}/10): Core stability physical therapy, lumbar support when seated, heat/ice alternating therapy, and spine-safe lifting/transfer precautions.")
            elif "shoulder" in pl_low:
                clinical_recs.append(f"Rotator Cuff & Shoulder Care ({pain_location} Pain {pain_level}/10): Codman pendulum exercises, passive range-of-motion stretching, avoidance of overhead reach, and topical analgesia.")
            elif "hand" in pl_low or "arm" in pl_low or "wrist" in pl_low:
                clinical_recs.append(f"Upper Limb & Hand Ergonomics ({pain_location} Pain {pain_level}/10): Gentle finger dexterity drills, warm water soaks, compression gloves, and adaptive wide-grip utensils for eating and writing.")
            elif "knee" in pl_low:
                clinical_recs.append(f"Knee Joint Rehabilitation ({pain_location} Pain {pain_level}/10): Low-impact quad-strengthening (straight leg raises), non-weight bearing aquatic therapy, supportive knee brace, and cold packs post-movement.")
            elif "leg" in pl_low or "thigh" in pl_low:
                clinical_recs.append(f"Lower Extremity Mobility Care ({pain_location} Pain {pain_level}/10): Venous return elevation when seated, compression stockings if indicated, calf pumps, and screening for peripheral arterial disease.")
            elif "feet" in pl_low or "foot" in pl_low or "ankle" in pl_low or "heel" in pl_low:
                clinical_recs.append(f"Podiatric & Ankle Protocol ({pain_location} Pain {pain_level}/10): Heel cushioning footwear with arch support, non-constrictive diabetic socks, ankle mobility circles, and skin inspection for calluses/ulcers.")
            elif "joint" in pl_low:
                clinical_recs.append(f"Rheumatological Joint Care ({pain_location} Pain {pain_level}/10): Warm morning baths for stiffness, low-impact joint mobility routines, anti-inflammatory dietary support, and joint protection techniques.")
            elif "full body" in pl_low or "body ache" in pl_low:
                clinical_recs.append(f"Systemic Vitality & Fatigue Care ({pain_location} Pain {pain_level}/10): Gentle pacing of daily activities, warm hydrotherapy, adequate restorative sleep routine, hydration check, and screening for fibromyalgia or viral myalgia.")
            else:
                clinical_recs.append(f"Pain Management: Multi-modal analgesia and localized physical therapy targeted for {pain_location} pain (severity {pain_level}/10).")
        if depression_score >= 6:
            clinical_recs.append("Behavioral Health: Social engagement programs, music/art therapy, and consultation with geriatric psychiatric services.")
        if hearing_impairment:
            clinical_recs.append("Sensory Support: Audiology evaluation for hearing aid calibration and clear face-to-face communication cues.")

        if not clinical_recs:
            clinical_recs.append("Preventative Care: Annual influenza and pneumococcal vaccination; routine sensory and bone density screenings.")

        # Emergency Action Triggers
        emergency_triggers = [
            "Sudden loss of balance, unexplained fall, or head trauma",
            "Acute confusion, delirium, or sudden speech/vision difficulty",
            "Chest pain, acute dyspnea, or oxygen saturation < 92%",
            "Systolic blood pressure > 180 mmHg or < 90 mmHg with dizziness",
            "Unrelieved severe pain spikes (Rating > 7/10) unresponsive to prescribed analgesics"
        ]

        return {
            "tier_code": tier_code,
            "tier_badge": tier_badge,
            "tier_color": tier_color,
            "risk_level": risk_category,
            "monitoring_frequency": monitoring_freq,
            "nursing_schedule": nurse_interval,
            "fall_precaution_level": fall_risk,
            "caregiver_hours": caregiver_hours,
            "caregiver_skill": caregiver_skill,
            "clinical_rationale": clinical_rationale,
            "vital_targets": vital_targets,
            "safety_checklist": safety_checklist,
            "adl_action_items": adl_protocols,
            "clinical_care_actions": clinical_recs,
            "emergency_escalation_triggers": emergency_triggers
        }

    def get_dataset_records(self, page=1, page_size=20, search="", risk_filter="All", care_filter="All", adl_filter="All"):
        if self.df_dataset is None:
            return {"total": 0, "page": page, "page_size": page_size, "records": []}

        df_filtered = self.df_dataset.copy()

        if search:
            search_str = str(search).strip().lower()
            df_filtered = df_filtered[
                df_filtered['resident_id'].astype(str).str.contains(search_str) |
                df_filtered['pain_location'].str.lower().str.contains(search_str) |
                df_filtered['adl_status'].str.lower().str.contains(search_str)
            ]

        if risk_filter and risk_filter != "All":
            risk_col = 'health_risk_category' if 'health_risk_category' in df_filtered.columns else 'health_risk_category_proxy'
            df_filtered = df_filtered[df_filtered[risk_col] == risk_filter]

        if care_filter and care_filter != "All":
            care_col = 'care_requirement' if 'care_requirement' in df_filtered.columns else 'care_requirement_proxy'
            df_filtered = df_filtered[df_filtered[care_col] == care_filter]

        if adl_filter and adl_filter != "All":
            if adl_filter == "Dependent":
                if 'dependency_status' in df_filtered.columns:
                    df_filtered = df_filtered[df_filtered['dependency_status'] == 1]
                else:
                    df_filtered = df_filtered[df_filtered['adl_status'].isin(["Fully Dependent", "Partially Dependent", "Dependent"])]
            elif adl_filter == "Independent":
                if 'dependency_status' in df_filtered.columns:
                    df_filtered = df_filtered[df_filtered['dependency_status'] == 0]
                else:
                    df_filtered = df_filtered[df_filtered['adl_status'] == "Independent"]
            else:
                df_filtered = df_filtered[df_filtered['adl_status'] == adl_filter]

        total = len(df_filtered)
        start = (page - 1) * page_size
        end = start + page_size

        records = df_filtered.iloc[start:end].to_dict(orient='records')
        return {
            "total": total,
            "page": page,
            "page_size": page_size,
            "total_pages": int(np.ceil(total / page_size)) if page_size > 0 else 1,
            "records": records
        }

    def get_resident_by_id(self, resident_id):
        if self.df_dataset is None:
            return None
        match = self.df_dataset[self.df_dataset['resident_id'] == int(resident_id)]
        if len(match) == 0:
            return None
        return match.iloc[0].to_dict()

# Global Engine Singleton
engine = ElderHealthEngine()

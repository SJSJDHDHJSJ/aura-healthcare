const express = require('express');
const bcrypt = require('bcrypt');
const crypto = require('crypto');
const Patient = require('../model/patient');
const Doctor = require('../model/doctor');
const Appointment = require('../model/appointment');
const AdminMessage = require('../model/adminMessage');
const sendMail = require('../nodemailer/sentMail');
const {
    createMedicalRecordsToken,
    createDoctorAccessToken,
    requireAccountAuth,
} = require('../middleware/medicalRecordsAuth');
const {
    resolveDateKey,
    saveTodaySnapshot,
    startCurrentWellnessDay,
} = require('../utils/fitnessTelemetry');

const router = express.Router();

function sanitizePatient(patientDoc) {
    if (!patientDoc) return null;
    return {
        username: patientDoc.username,
        displayName: patientDoc.displayName || patientDoc.username,
        mailid: patientDoc.mailid,
        role: patientDoc.role || 'user',
        gender: patientDoc.gender || '',
        profilePic: patientDoc.profilePic || '',
        questionnaire: patientDoc.questionnaire || { completedSections: {} },
        wellnessMetrics: patientDoc.wellnessMetrics || {
            calories: 0,
            hydrationCups: 0,
            sleepHours: 0,
            steps: 0,
            treadmillDistanceMeters: 0,
            mood: 'Not logged yet',
            lastActiveDate: '',
        },
        dailyHistory: patientDoc.dailyHistory || [],
        womensHealthData: patientDoc.womensHealthData || {
            cycleData: {},
            logs: [],
            concerns: {},
        },
        mealLogs: patientDoc.mealLogs || [],
        cycleLogs: patientDoc.cycleLogs || [],
        fitnessDevices: patientDoc.fitnessDevices || [],
        fitnessSamples: (patientDoc.fitnessSamples || []).slice(-500),
        blockedDoctors: patientDoc.blockedDoctors || [],
    };
}

function validPassword(password) {
    return typeof password === 'string' &&
        password.length >= 8 &&
        Buffer.byteLength(password, 'utf8') <= 72;
}

function clearOtp(patient) {
    patient.otp = null;
    patient.otpHash = undefined;
    patient.otpPurpose = null;
    patient.otpExpiry = null;
    patient.otpAttempts = 0;
}

function clearUsernameRecovery(patient) {
    patient.usernameRecoveryTokenHash = null;
    patient.usernameRecoveryTokenExpiry = null;
}

function emailPattern(email) {
    return new RegExp(`^${email.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`, 'i');
}

async function updateUsernameReferences(oldUsername, newUsername) {
    await Appointment.updateMany(
        { patientUsername: oldUsername },
        { $set: { patientUsername: newUsername } }
    );
}

async function validateOtp(patient, otp, purpose, res) {
    if (patient.otpPurpose !== purpose || !patient.otpHash) {
        res.status(400).json({ error: 'Invalid or expired OTP' });
        return false;
    }

    if (!patient.otpExpiry || patient.otpExpiry <= new Date()) {
        clearOtp(patient);
        await patient.save();
        res.status(400).json({ error: 'OTP has expired' });
        return false;
    }

    const matches = await bcrypt.compare(String(otp), patient.otpHash);
    if (!matches) {
        patient.otpAttempts = (patient.otpAttempts || 0) + 1;
        if (patient.otpAttempts >= 3) {
            clearOtp(patient);
            await patient.save();
            res.status(400).json({ error: 'Too many incorrect attempts. Please request a new OTP.' });
            return false;
        }
        await patient.save();
        res.status(400).json({ error: 'Incorrect OTP' });
        return false;
    }

    clearOtp(patient);
    return true;
}


router.post('/register', async (req, res) => {
    try {
        const { username, mailid, password, gender, displayName } = req.body;

        if (!username || !mailid || !password) {
            return res.status(400).json({ error: 'Username, email, and password are required.' });
        }

        if (!validPassword(password)) {
            return res.status(400).json({ error: 'Password must be between 8 and 72 characters.' });
        }

        const normalizedUsername = username.trim();
        const normalizedEmail = mailid.trim().toLowerCase();

        const [existingPatient, existingDoctor] = await Promise.all([
            Patient.findOne({
                $or: [{ username: normalizedUsername }, { mailid: normalizedEmail }],
            }),
            Doctor.findOne({
                $or: [{ username: normalizedUsername }, { mailid: normalizedEmail }],
            }),
        ]);

        if (existingPatient || existingDoctor) {
            return res.status(400).json({ error: 'An account with that username or email already exists.' });
        }

        const hashedPassword = await bcrypt.hash(password, 10);
        const otp = crypto.randomInt(100000, 999999);
        const otpHash = await bcrypt.hash(String(otp), 10);

        const newPatient = new Patient({
            username: normalizedUsername,
            displayName: displayName ? displayName.trim() : normalizedUsername,
            mailid: normalizedEmail,
            password: hashedPassword,
            gender: gender || '',
            role: 'user',
            isVerified: false,
            otp,
            otpHash,
            otpPurpose: 'verification',
            otpExpiry: new Date(Date.now() + 10 * 60 * 1000),
            otpAttempts: 0,
        });

        await newPatient.save();

        try {
            await sendMail(newPatient.mailid, otp, 'verification');
        } catch (mailErr) {
            
            await Patient.deleteOne({ _id: newPatient._id }).catch(() => {});
            console.error('Failed to send registration OTP email to patient:', mailErr);
            return res.status(500).json({ error: 'Registration failed: could not send verification email. Please try again.' });
        }

        return res.status(201).json({
            message: 'Registration successful! An OTP has been sent to your email.',
            user: sanitizePatient(newPatient),
            requiresVerification: true,
        });
    } catch (err) {
        console.error('Patient register error:', err);
        return res.status(500).json({ error: 'Registration failed. Please try again.' });
    }
});


router.post('/login', async (req, res) => {
    try {
        const { username, password } = req.body;
        if (!username || !password) {
            return res.status(400).json({ error: 'Username or email and password are required.' });
        }

        const normalized = username.trim();
        const patient = await Patient.findOne({
            $or: [{ username: normalized }, { mailid: normalized.toLowerCase() }],
        });

        if (!patient) {
            return res.status(404).json({ error: "User doesn't exist, register instead" });
        }

        if (patient.deletionScheduledFor) {
            if (patient.deletionScheduledFor > new Date()) {
                return res.status(403).json({
                    error: 'This account is scheduled for deletion. Would you like to restore it?',
                    code: 'ACCOUNT_PENDING_DELETION',
                    pendingDeletion: true,
                    username: patient.username,
                    role: 'user',
                });
            }
            
            return res.status(403).json({
                error: 'This account has been permanently deleted.',
                code: 'ACCOUNT_DELETED',
            });
        }

        if (patient.isVerified === false) {
            return res.status(403).json({
                error: 'Please verify your email address before signing in. Check your inbox for the OTP code.',
                unverified: true,
                username: patient.username,
                mailid: patient.mailid,
                role: 'user',
            });
        }

        const isMatch = await bcrypt.compare(password, patient.password);
        if (!isMatch) {
            return res.status(401).json({ error: 'Incorrect password. Please try again.' });
        }

        const loginDayKey = resolveDateKey(req.body.clientDate || req.headers['x-client-date']);
        if (startCurrentWellnessDay(patient, loginDayKey)) {
            patient.markModified('wellnessMetrics');
            patient.markModified('dailyHistory');
            await patient.save();
        }

        const token = createMedicalRecordsToken(patient);
        return res.status(200).json({
            message: 'Signed in successfully.',
            user: sanitizePatient(patient),
            role: 'user',
            medicalRecordsToken: token,
        });
    } catch (err) {
        console.error('Patient login error:', err);
        return res.status(500).json({ error: 'Login failed. Please try again.' });
    }
});


router.post(['/send-otp', '/forgotpassword'], async (req, res) => {
    try {
        const { username, purpose = 'password-reset' } = req.body;
        if (!username) {
            return res.status(400).json({ error: 'Username or email is required.' });
        }

        const normalized = username.trim();
        let account = await Patient.findOne({
            $or: [{ username: normalized }, { mailid: normalized.toLowerCase() }],
        });

        if (!account) {
            account = await Doctor.findOne({
                $or: [{ username: normalized }, { mailid: normalized.toLowerCase() }],
            });
        }

        if (!account) {
            return res.status(200).json({
                message: "If that account exists, we've sent a 6-digit code to your email.",
            });
        }

        const otp = crypto.randomInt(100000, 999999);
        const otpHash = await bcrypt.hash(String(otp), 10);

        account.otp = otp;
        account.otpHash = otpHash;
        account.otpPurpose = purpose;
        account.otpExpiry = new Date(Date.now() + 10 * 60 * 1000);
        account.otpAttempts = 0;
        await account.save();

        await sendMail(
            account.mailid,
            otp,
            purpose
        );

        return res.status(200).json({
            message: "If that account exists, we've sent a 6-digit code to your email.",
        });
    } catch (err) {
        console.error('Patient send-otp error:', err);
        return res.status(500).json({ error: 'Failed to send OTP.' });
    }
});


router.post('/verify-otp', async (req, res) => {
    try {
        const { username, otp } = req.body;
        if (!username || !otp) {
            return res.status(400).json({ error: 'Username and OTP are required.' });
        }

        const normalized = username.trim();
        let account = await Patient.findOne({
            $or: [{ username: normalized }, { mailid: normalized.toLowerCase() }],
        }).select('+otpHash');

        if (!account) {
            account = await Doctor.findOne({
                $or: [{ username: normalized }, { mailid: normalized.toLowerCase() }],
            }).select('+otpHash');
        }

        if (!account) {
            return res.status(400).json({ error: 'Invalid request' });
        }

        const purposeToValidate = req.body.purpose || account.otpPurpose || 'verification';
        const valid = await validateOtp(account, otp, purposeToValidate, res);
        if (!valid) return;

        account.isVerified = true;
        await account.save();
        const accountRole = account.role || (account.specialty ? 'doctor' : 'user');
        const medToken = createMedicalRecordsToken(account);
        const docToken = accountRole === 'doctor' ? createDoctorAccessToken(account) : undefined;
        return res.status(200).json({
            message: 'OTP verified successfully',
            user: {
                username: account.username,
                mailid: account.mailid,
                role: accountRole,
                displayName: account.displayName || account.username,
            },
            token: docToken || medToken,
            medicalRecordsToken: medToken,
            doctorAccessToken: docToken,
        });
    } catch (err) {
        console.error('Patient verify-otp error:', err);
        return res.status(500).json({ error: 'Failed to verify OTP' });
    }
});


router.post('/reset-password', async (req, res) => {
    try {
        const { username, otp, newPassword } = req.body;
        if (!username || !otp || !newPassword) {
            return res.status(400).json({ error: 'Missing required fields.' });
        }

        if (!validPassword(newPassword)) {
            return res.status(400).json({ error: 'Password must be between 8 and 72 characters.' });
        }

        const normalized = username.trim();
        let account = await Patient.findOne({
            $or: [{ username: normalized }, { mailid: normalized.toLowerCase() }],
        }).select('+otpHash');

        if (!account) {
            account = await Doctor.findOne({
                $or: [{ username: normalized }, { mailid: normalized.toLowerCase() }],
            }).select('+otpHash');
        }

        if (!account) {
            return res.status(400).json({ error: 'Invalid request' });
        }

        const valid = await validateOtp(account, otp, 'password-reset', res);
        if (!valid) return;

        account.password = await bcrypt.hash(newPassword, 10);
        await account.save();

        return res.status(200).json({ message: 'Password reset successfully. You can now sign in.' });
    } catch (err) {
        console.error('Patient reset-password error:', err);
        return res.status(500).json({ error: 'Failed to reset password.' });
    }
});


router.post('/forgot-username', async (req, res) => {
    try {
        const mailid = String(req.body.mailid || '').trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mailid)) {
            return res.status(400).json({ error: 'Enter a valid email address.' });
        }

        const genericMessage = 'If an eligible account exists, an OTP has been sent to its registered email.';
        let account = await Patient.findOne({
            mailid: emailPattern(mailid),
            deletionScheduledFor: null,
        }).select('+otpHash');

        if (!account) {
            account = await Doctor.findOne({
                mailid: emailPattern(mailid),
                deletionScheduledFor: null,
            }).select('+otpHash');
        }

        if (!account) {
            return res.status(200).json({ message: genericMessage });
        }

        const otp = String(crypto.randomInt(100000, 999999));
        account.otp = otp;
        account.otpHash = await bcrypt.hash(otp, 10);
        account.otpPurpose = 'username-recovery';
        account.otpExpiry = new Date(Date.now() + 10 * 60 * 1000);
        account.otpAttempts = 0;
        await account.save();

        await sendMail(account.mailid, otp, 'username-recovery');
        return res.status(200).json({ message: genericMessage });
    } catch (error) {
        console.error('Patient forgot-username error:', error);
        return res.status(500).json({ error: 'Failed to send username recovery code.' });
    }
});


router.post('/verify-username-otp', async (req, res) => {
    try {
        const mailid = String(req.body.mailid || '').trim();
        const otp = String(req.body.otp || '').trim();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mailid) || !otp) {
            return res.status(400).json({ error: 'Email and OTP are required.' });
        }

        let account = await Patient.findOne({
            mailid: emailPattern(mailid),
            deletionScheduledFor: null,
        }).select('+otpHash');

        if (!account) {
            account = await Doctor.findOne({
                mailid: emailPattern(mailid),
                deletionScheduledFor: null,
            }).select('+otpHash');
        }

        if (!account) {
            return res.status(400).json({ error: 'Invalid or expired OTP.' });
        }

        const valid = await validateOtp(account, otp, 'username-recovery', res);
        if (!valid) return;

        const recoveryToken = crypto.randomBytes(32).toString('hex');
        account.usernameRecoveryTokenHash = crypto
            .createHash('sha256')
            .update(recoveryToken)
            .digest('hex');
        account.usernameRecoveryTokenExpiry = new Date(Date.now() + 10 * 60 * 1000);
        clearOtp(account);
        await account.save();

        return res.status(200).json({
            message: 'Email verified successfully.',
            recoveryToken,
            username: account.username,
        });
    } catch (error) {
        console.error('Patient verify-username-otp error:', error);
        return res.status(500).json({ error: 'Failed to verify OTP.' });
    }
});


router.post('/reset-username', async (req, res) => {
    try {
        const recoveryToken = String(req.body.recoveryToken || '');
        const newUsername = String(req.body.newUsername || '').trim();
        if (!/^[A-Za-z0-9_.-]{3,30}$/.test(newUsername)) {
            return res.status(400).json({
                error: 'Username must be 3–30 characters using letters, numbers, dots, underscores, or hyphens.',
            });
        }
        if (!recoveryToken) {
            return res.status(400).json({ error: 'Invalid or expired username recovery session.' });
        }

        const recoveryTokenHash = crypto
            .createHash('sha256')
            .update(recoveryToken)
            .digest('hex');

        let account = await Patient.findOne({
            usernameRecoveryTokenHash: recoveryTokenHash,
            usernameRecoveryTokenExpiry: { $gt: new Date() },
            deletionScheduledFor: null,
        }).select('+usernameRecoveryTokenHash +usernameRecoveryTokenExpiry');

        let isDoctor = false;
        if (!account) {
            account = await Doctor.findOne({
                usernameRecoveryTokenHash: recoveryTokenHash,
                usernameRecoveryTokenExpiry: { $gt: new Date() },
                deletionScheduledFor: null,
            }).select('+usernameRecoveryTokenHash +usernameRecoveryTokenExpiry');
            isDoctor = true;
        }

        if (!account) {
            return res.status(400).json({ error: 'Invalid or expired username recovery session.' });
        }

        if (newUsername === account.username) {
            clearUsernameRecovery(account);
            await account.save();
            return res.status(200).json({
                message: 'Username kept as current.',
                user: { username: account.username },
            });
        }

        
        const [takenPatient, takenDoctor] = await Promise.all([
            Patient.findOne({ username: newUsername }),
            Doctor.findOne({ username: newUsername }),
        ]);
        if (takenPatient || takenDoctor) {
            return res.status(409).json({ error: 'That username is already taken. Please choose another.' });
        }

        const oldUsername = account.username;
        account.username = newUsername;
        clearUsernameRecovery(account);
        await account.save();

        if (isDoctor) {
            await Appointment.updateMany(
                { doctorUsername: oldUsername },
                { $set: { doctorUsername: newUsername } }
            );
        } else {
            await updateUsernameReferences(oldUsername, newUsername);
        }

        return res.status(200).json({
            message: 'Username updated successfully.',
            user: { username: account.username },
        });
    } catch (error) {
        console.error('Patient reset-username error:', error);
        return res.status(500).json({ error: 'Failed to update username.' });
    }
});


router.post('/restore-account', async (req, res) => {
    try {
        const username = String(req.body.username || '').trim();
        const { password } = req.body;
        const patient = await Patient.findOne({ username });
        if (!patient || !patient.deletionScheduledFor) {
            return res.status(400).json({ error: 'No restorable account was found.' });
        }
        if (patient.deletionScheduledFor <= new Date()) {
            return res.status(410).json({
                error: 'The 30-day restoration period has ended.',
            });
        }
        if (typeof password !== 'string' || !(await bcrypt.compare(password, patient.password))) {
            return res.status(401).json({ error: 'Incorrect password.' });
        }

        patient.deletionScheduledFor = null;
        await patient.save();
        return res.status(200).json({
            message: 'Account restored successfully.',
            user: sanitizePatient(patient),
            medicalRecordsToken: createMedicalRecordsToken(patient),
        });
    } catch (error) {
        console.error(error);
        return res.status(500).json({ error: 'Failed to restore account.' });
    }
});


router.get('/profile/:username', requireAccountAuth, async (req, res) => {
    try {
        if (req.accountUser.username !== req.params.username) {
            return res.status(403).json({ error: 'You can only access your own profile.' });
        }
        const patient = await Patient.findOne({
            username: req.params.username,
            deletionScheduledFor: null,
        });
        if (!patient) {
            return res.status(404).json({ error: 'Patient not found' });
        }

        const todayStr = resolveDateKey(req.query.date || req.headers['x-client-date']);
        const rolledOver = startCurrentWellnessDay(patient, todayStr);
        if (rolledOver) {
            patient.markModified('wellnessMetrics');
            patient.markModified('dailyHistory');
            await patient.save();
        }

        return res.status(200).json({ user: sanitizePatient(patient), currentDateKey: todayStr });
    } catch (error) {
        console.error(error);
        return res.status(500).json({ error: 'Failed to fetch patient profile' });
    }
});


router.put('/profile/:username', requireAccountAuth, async (req, res) => {
    try {
        const oldUsername = req.params.username;
        if (req.accountUser.username !== oldUsername) {
            return res.status(403).json({ error: 'You can only update your own profile.' });
        }
        const patient = await Patient.findOne({
            username: oldUsername,
            deletionScheduledFor: null,
        });
        if (!patient) {
            return res.status(404).json({ error: 'Patient not found' });
        }

        const {
            newUsername,
            currentPassword,
            questionnaire,
            wellnessMetrics,
            womensHealthData,
            mealLogs,
            cycleLogs,
            gender,
            profilePic,
            mailid,
            displayName,
        } = req.body;

        const normalizedUsername = typeof newUsername === 'string'
            ? newUsername.trim()
            : oldUsername;
        const usernameChanged = normalizedUsername !== oldUsername;
        if (usernameChanged) {
            if (!/^[A-Za-z0-9_.-]{3,30}$/.test(normalizedUsername)) {
                return res.status(400).json({
                    error: 'Username must be 3–30 characters using letters, numbers, dots, underscores, or hyphens.',
                });
            }
            if (typeof currentPassword !== 'string' ||
                !(await bcrypt.compare(currentPassword, patient.password))) {
                return res.status(401).json({
                    error: 'Enter your current password to change your username.',
                });
            }
            const exists = await Patient.exists({ username: normalizedUsername });
            if (exists) {
                return res.status(409).json({ error: 'That username is already in use.' });
            }
        }

        if (mailid !== undefined &&
            (typeof mailid !== 'string' || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(mailid.trim()))) {
            return res.status(400).json({ error: 'Enter a valid email address.' });
        }
        if (mailid !== undefined && mailid.trim().toLowerCase() !== patient.mailid.toLowerCase()) {
            if (await Patient.exists({
                _id: { $ne: patient._id },
                mailid: emailPattern(mailid.trim()),
            })) {
                return res.status(409).json({ error: 'An account with this email address already exists.' });
            }
        }
        if (
            displayName !== undefined &&
            (typeof displayName !== 'string' || displayName.trim().length > 60)
        ) {
            return res.status(400).json({ error: 'Display name must be 60 characters or fewer.' });
        }
        if (profilePic !== undefined &&
            (typeof profilePic !== 'string' || profilePic.length > 7_000_000)) {
            return res.status(400).json({ error: 'Profile image must be smaller than 5 MB.' });
        }

        const todayStr = resolveDateKey(
            req.body.clientDate || req.query.date || req.headers['x-client-date']
        );
        if (startCurrentWellnessDay(patient, todayStr)) {
            patient.markModified('wellnessMetrics');
            patient.markModified('dailyHistory');
        }

        if (usernameChanged) {
            patient.username = normalizedUsername;
            clearUsernameRecovery(patient);
        }
        if (questionnaire !== undefined) {
            patient.questionnaire = questionnaire;
            if (questionnaire.gender) {
                patient.gender = questionnaire.gender;
            }
            patient.markModified('questionnaire');
        }
        if (gender !== undefined) {
            patient.gender = gender;
        }
        if (profilePic !== undefined) {
            patient.profilePic = profilePic;
        }
        const emailChanged = mailid !== undefined &&
            mailid.trim().toLowerCase() !== patient.mailid.toLowerCase();
        if (mailid !== undefined) {
            patient.mailid = mailid.trim();
        }
        if (emailChanged) {
            clearUsernameRecovery(patient);
        }
        if (displayName !== undefined) {
            patient.displayName = displayName.trim();
        }

        if (wellnessMetrics !== undefined) {
            const updatedWellness = {
                ...(patient.wellnessMetrics || {}),
                ...wellnessMetrics,
                lastActiveDate: todayStr,
            };
            patient.wellnessMetrics = updatedWellness;
            patient.markModified('wellnessMetrics');
            saveTodaySnapshot(patient, todayStr, new Date());
            patient.markModified('dailyHistory');
        }

        if (womensHealthData !== undefined) {
            patient.womensHealthData = {
                ...(patient.womensHealthData || {}),
                ...womensHealthData,
            };
            patient.markModified('womensHealthData');
        }

        if (mealLogs !== undefined) {
            if (!Array.isArray(mealLogs) || mealLogs.length > 200) {
                return res.status(400).json({ error: 'You can save up to 200 meal records.' });
            }

            const validMealTypes = new Set(['Breakfast', 'Lunch', 'Dinner', 'Snack']);
            const normalizedMealLogs = mealLogs.map((log, index) => {
                const title = typeof log?.title === 'string' ? log.title.trim() : '';
                const date = typeof log?.date === 'string' ? log.date : '';
                const kcal = Number(log?.kcal);
                if (
                    !title || title.length > 120 ||
                    !/^\d{4}-\d{2}-\d{2}$/.test(date) ||
                    !Number.isFinite(kcal) || kcal < 0 || kcal > 20000
                ) {
                    throw new Error(`Invalid meal record at position ${index + 1}.`);
                }
                return {
                    id: String(log.id || `${Date.now()}-${index}`),
                    title,
                    mealType: validMealTypes.has(log.mealType) ? log.mealType : 'Snack',
                    kcal: Math.round(kcal),
                    time: typeof log.time === 'string' ? log.time.slice(0, 30) : '',
                    date,
                    archived: Boolean(log.archived),
                    items: Array.isArray(log.items) ? log.items.slice(0, 30) : [],
                    micronutrients: typeof log.micronutrients === 'string'
                        ? log.micronutrients.slice(0, 1000)
                        : '',
                    imageUrl: typeof log.imageUrl === 'string' && log.imageUrl.startsWith('https://')
                        ? log.imageUrl.slice(0, 500)
                        : '',
                    imagePublicId: typeof log.imagePublicId === 'string'
                        ? log.imagePublicId.slice(0, 200)
                        : '',
                };
            });

            patient.mealLogs = normalizedMealLogs;
            patient.markModified('mealLogs');
            const mealCalories = normalizedMealLogs
                .filter((log) => log.date === todayStr && !log.archived)
                .reduce((total, log) => total + log.kcal, 0);
            const updatedWellness = {
                ...(patient.wellnessMetrics || {}),
                calories: mealCalories,
                lastActiveDate: todayStr,
            };
            patient.wellnessMetrics = updatedWellness;
            patient.markModified('wellnessMetrics');

            if (!patient.dailyHistory) patient.dailyHistory = [];
            const historyIndex = patient.dailyHistory.findIndex((entry) => entry.date === todayStr);
            const daySnapshot = {
                date: todayStr,
                calories: mealCalories,
                hydrationCups: updatedWellness.hydrationCups || 0,
                sleepHours: updatedWellness.sleepHours || 0,
                steps: updatedWellness.steps || 0,
                treadmillDistanceMeters: updatedWellness.treadmillDistanceMeters || 0,
                mood: updatedWellness.mood || '',
                updatedAt: new Date(),
            };
            if (historyIndex >= 0) patient.dailyHistory[historyIndex] = daySnapshot;
            else patient.dailyHistory.push(daySnapshot);
            patient.markModified('dailyHistory');
        }

        if (cycleLogs !== undefined) {
            patient.cycleLogs = cycleLogs;
            patient.markModified('cycleLogs');
        }

        await patient.save();

        if (usernameChanged) {
            await updateUsernameReferences(oldUsername, normalizedUsername);
        }

        return res.status(200).json({
            message: 'Profile updated successfully',
            user: sanitizePatient(patient),
            ...(usernameChanged
                ? { medicalRecordsToken: createMedicalRecordsToken(patient) }
                : {}),
        });
    } catch (error) {
        console.error(error);
        return res.status(500).json({ error: 'Failed to update profile' });
    }
});


router.post('/change-password', async (req, res) => {
    try {
        const { username, currentPassword, newPassword } = req.body;
        if (!username || !currentPassword || !validPassword(newPassword)) {
            return res.status(400).json({
                error: 'All fields are required. New passwords must have at least 8 characters.',
            });
        }
        if (Buffer.byteLength(newPassword, 'utf8') > 72) {
            return res.status(400).json({ error: 'Password is too long. Please choose a shorter password.' });
        }

        const patient = await Patient.findOne({ username, deletionScheduledFor: null });
        if (!patient) {
            return res.status(404).json({ error: 'Patient not found' });
        }

        const match = await bcrypt.compare(currentPassword, patient.password);
        if (!match) {
            return res.status(400).json({ error: 'Current password does not match' });
        }

        const hashedPassword = await bcrypt.hash(newPassword, 11);
        patient.password = hashedPassword;
        clearOtp(patient);
        clearUsernameRecovery(patient);
        await patient.save();

        return res.status(200).json({
            message: 'Password changed successfully',
            medicalRecordsToken: createMedicalRecordsToken(patient),
        });
    } catch (error) {
        console.error(error);
        return res.status(500).json({ error: 'Failed to change password' });
    }
});


router.delete('/profile/:username', requireAccountAuth, async (req, res) => {
    try {
        const { username } = req.params;
        const { password } = req.body;
        if (req.accountUser.username !== username) {
            return res.status(403).json({ error: 'You can only delete your own account.' });
        }
        const patient = await Patient.findOne({ username, deletionScheduledFor: null });
        if (!patient) {
            return res.status(404).json({ error: 'Patient not found' });
        }

        if (typeof password !== 'string' || !(await bcrypt.compare(password, patient.password))) {
            return res.status(401).json({ error: 'Incorrect password.' });
        }

        const deletionScheduledFor = new Date(Date.now() + 30 * 24 * 60 * 60 * 1000);
        patient.deletionScheduledFor = deletionScheduledFor;
        clearOtp(patient);
        clearUsernameRecovery(patient);
        await patient.save();
        await AdminMessage.deleteMany({
            participantRole: 'user',
            participantUsername: patient.username,
        });

        return res.status(200).json({
            message: 'Account scheduled for deletion. You can restore it within 30 days by signing in.',
            deletionScheduledFor,
        });
    } catch (error) {
        console.error(error);
        return res.status(500).json({ error: 'Failed to delete account' });
    }
});

module.exports = router;

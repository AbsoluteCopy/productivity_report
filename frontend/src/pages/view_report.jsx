import { useState, useEffect, useRef } from 'react';
import { canSeeActualTime } from '../config/features';
import { useNavigate } from 'react-router-dom';
import ExcelJS from "exceljs";
import { saveAs } from "file-saver";
import API_BASE_URL from "../config";
import {
    Chart as ChartJS,
    CategoryScale,
    LinearScale,
    BarElement,
    ArcElement,
    Title,
    Tooltip,
    Legend,
} from 'chart.js';
import { Bar, Pie } from 'react-chartjs-2';
import axios from 'axios';
import Swal from 'sweetalert2';
import { parseDateInTimezone, formatDateString, isMoreThanOneMonthOld as checkIsMoreThanOneMonthOld, getTimezone, parseNaiveDateTime } from '../utils/dateUtils';
import { isDarkMode } from '../utils/darkMode';

ChartJS.register(
    CategoryScale,
    LinearScale,
    BarElement,
    ArcElement,
    Title,
    Tooltip,
    Legend
);

const ViewReport = () => {
    const navigate = useNavigate();

    const today = new Date();

    const [selectedMonth, setSelectedMonth] = useState(today.getMonth() + 1);
    const [selectedYear, setSelectedYear] = useState(today.getFullYear());
    const [selectedUser, setSelectedUser] = useState('');

    const [dailyReports, setDailyReports] = useState([]);
    const [expandedRows, setExpandedRows] = useState({});
    const [role, setRole] = useState('');
    const [users, setUsers] = useState([]);
    const [currentUser, setCurrentUser] = useState(null);
    const [loading, setLoading] = useState(false);
    const [taskCategories, setTaskCategories] = useState([]);
    const [activityData, setActivityData] = useState([]);

    const topScrollbarRef = useRef(null);
    const tableContainerRef = useRef(null);
    const scrollContentRef = useRef(null);


    useEffect(() => {
        const user = JSON.parse(localStorage.getItem("user"));

        if (!user) return;

        setCurrentUser(user);
        setRole(user.role);
    }, []);

    useEffect(() => {
        if ((role === 'admin' || role === 'viewer' || role === 'hr' || role === 'supervisor')) {
            fetchUsers();
        }
    }, [role]);

    useEffect(() => {
        if (!currentUser) return;

        fetchReports(
            currentUser,
            selectedYear,
            selectedMonth,
            selectedUser
        );

        fetchCategories(selectedUser);
    }, [currentUser, selectedYear, selectedMonth, selectedUser]);


    const fetchCategories = async (userId = '') => {
        try {
            const user = JSON.parse(localStorage.getItem('user'));
            if (!user) return;

            const selectedReportUser = users.find(user => String(user.id) === String(userId));
            let userTaskList = selectedReportUser?.task_list || [];
            if (!selectedReportUser) {
                const userRes = await axios.get(
                    userId ? `${API_BASE_URL}/users/${userId}/` : `${API_BASE_URL}/users/me/`,
                    {
                        headers: {
                            'Authorization': `Bearer ${localStorage.getItem('token')}`
                        }
                    }
                );
                userTaskList = userRes.data.task_list || [];
            }

            // Fetch all task categories
            const categoriesRes = await axios.get(`${API_BASE_URL}/task-categories/`, {
                headers: {
                    'Authorization': `Bearer ${localStorage.getItem('token')}`
                }
            });
            const allCategories = categoriesRes.data;

            // If admin, hr, supervisor, or user has no specific task list assigned, allow all categories
            if (user.role === 'admin' || user.role === 'hr' || user.role === 'supervisor' || userTaskList.length === 0) {
                setTaskCategories(allCategories);
            } else {
                const filteredCategories = allCategories.filter(category =>
                    userTaskList.includes(category.id)
                );
                // If user's assigned categories don't match active categories, fallback to all
                setTaskCategories(filteredCategories.length > 0 ? filteredCategories : allCategories);
            }
        } catch (err) {
            console.error(err);
            Swal.fire({
                icon: "error",
                title: "Error",
                text: err.response?.data?.detail || "Something went wrong.",
            });
        }
    };

    const toggleTaskList = (key) => {
        setExpandedRows(prev => ({
            ...prev,
            [key]: !prev[key]
        }));
    };

    const canEdit = ['admin', 'hr', 'supervisor'].includes(currentUser?.role);

    const isMoreThanOneMonthOld = (reportDate) => {
        return checkIsMoreThanOneMonthOld(reportDate);
    };

    const handleEdit = (report) => {
        if (!report || !report.id) return;
        navigate(`/new_data?edit=${report.id}&from=view_report`);
    };

    const handleDelete = async (report) => {
        if (!report || !report.id) return;
        const confirmResult = await Swal.fire({
            title: 'Delete this Report?',
            text: `Are you sure you want to permanently delete this report for ${report.date}? This action cannot be undone.`,
            icon: 'warning',
            showCancelButton: true,
            confirmButtonColor: '#d33',
            cancelButtonColor: '#6c757d',
            confirmButtonText: 'Yes, Delete',
            cancelButtonText: 'Cancel'
        });
        if (!confirmResult.isConfirmed) return;

        try {
            const token = localStorage.getItem('token');
            await axios.delete(`${API_BASE_URL}/daily-reports/${report.id}/`, {
                headers: token ? { Authorization: `Bearer ${token}` } : {}
            });
            await Swal.fire({
                title: 'Deleted!',
                text: 'The report has been deleted.',
                icon: 'success',
                timer: 1500,
                showConfirmButton: false
            });
            fetchReports(currentUser, selectedYear, selectedMonth, selectedUser);
        } catch (err) {
            console.error('Error deleting report:', err);
            Swal.fire({
                title: 'Error',
                text: err.response?.data?.error || 'Failed to delete report.',
                icon: 'error'
            });
        }
    };

    const fetchUsers = async () => {
        try {
            const response = await fetch(`${API_BASE_URL}/users/`, {
                headers: {
                    'Authorization': `Bearer ${localStorage.getItem('token')}`
                }
            });
            if (!response.ok) {
                throw new Error('Failed to fetch users');
            }
            const data = await response.json();

            let filteredUsers = data.filter(u => u.role === 'employee');

            const userData = localStorage.getItem("user");
            const loggedInUser = userData ? JSON.parse(userData) : null;

            // Viewer, HR, and Supervisor roles can only see employees from their own company
            if ((loggedInUser?.role === 'hr' || loggedInUser?.role === 'viewer' || loggedInUser?.role === 'supervisor') && loggedInUser?.company) {
                filteredUsers = filteredUsers.filter(u => u.company === loggedInUser.company);
            }

            setUsers(filteredUsers);

        } catch (error) {
            console.error("Error fetching users:", error);
        }
    };

    const fetchReports = async (user, year, month, userId = '') => {
        setLoading(true);
        try {
            let url;

            if (role === 'admin' || role === 'viewer' || role === 'hr' || role === 'supervisor') {
                if (userId === '') {
                    return;
                }
                url = `${API_BASE_URL}/daily-reports/?year=${year}&month=${month}${userId ? `&user_id=${userId}` : ''}`;
            } else {
                url = `${API_BASE_URL}/users/${user.id}/reports/?year=${year}&month=${month}`;
            }

            const response = await fetch(url, {
                headers: {
                    'Authorization': `Bearer ${localStorage.getItem('token')}`
                }
            });

            if (!response.ok) {
                throw new Error("Failed to fetch reports");
            }

            const data = await response.json();

            setDailyReports(data);
            processActivityData(data);
        } catch (error) {
            console.error('Error fetching reports:', error);

        } finally {
            setLoading(false);
        }
    };

    const processActivityData = (reports) => {
        const activities = [];

        reports.forEach(report => {
            if (!report.time_added || !report.time_finished) return;
            if (report.status === 'Deleted') return;

            const displayCategory = getReportCategory(report);

            // Parse time_added/time_finished. Values may be ISO datetimes,
            // MySQL "YYYY-MM-DD HH:MM:SS" wall-clock strings, or legacy "HH:mm".
            const parseActivityTime = (value) => {
                if (!value) return null;
                if (value.includes('T') || value.includes('Z')) {
                    const d = new Date(value);
                    return isNaN(d.getTime()) ? null : d;
                }
                const naive = parseNaiveDateTime(value);
                if (naive) {
                    return new Date(naive.year, naive.month - 1, naive.day, naive.hour, naive.minute, naive.second);
                }
                const d = new Date(`${report.date}T${value}`);
                return isNaN(d.getTime()) ? null : d;
            };

            const startDate = parseActivityTime(report.time_added);
            const endDate = parseActivityTime(report.time_finished);
            if (!startDate || !endDate) return;

            // Format times for display
            const formatTime = (date) => {
                if (!date || isNaN(date.getTime())) return '';
                return date.toLocaleTimeString('en-US', {
                    hour: '2-digit',
                    minute: '2-digit',
                    hour12: false
                });
            };

            activities.push({
                date: report.date,
                category: displayCategory,
                task_category: report.task_category,
                sub_category: report.sub_category,
                time_added: formatTime(startDate),
                time_finished: formatTime(endDate),
                start: startDate,
                end: endDate,
                number_of_tasks: report.number_of_tasks,
                task_list: report.task_list
            });
        });

        setActivityData(activities);
    };

    const months = Array.from({ length: 12 }, (_, i) => {
        const date = new Date();
        date.setMonth(i);

        return {
            value: i + 1,
            label: date.toLocaleString('default', {
                month: 'long',
                timeZone: getTimezone()
            })
        };
    });

    const getReportCategory = (report) => {
        if (!report) return '';
        if (report.task_category === 'Others' && report.sub_category && report.sub_category.trim()) {
            return report.sub_category.trim();
        }
        return report.task_category === 'Other' ? 'Others' : (report.task_category || '');
    };

    const groupedReports = (dailyReports || []).map(report => {
        const catName = getReportCategory(report);
        return {
            ...report,
            display_category: catName,
            number_of_tasks: Number(report.number_of_tasks || 0),
            meeting_count: Number(report.meeting_count || 0),
            task_list: [...(report.task_list || [])]
        };
    }).sort((a, b) => {
        const [aYear, aMonth, aDay] = a.date.split('-');
        const [bYear, bMonth, bDay] = b.date.split('-');
        const dateCompare = parseDateInTimezone(a.date) - parseDateInTimezone(b.date);

        if (dateCompare !== 0) {
            return dateCompare;
        }

        const catA = a.display_category || a.task_category || '';
        const catB = b.display_category || b.task_category || '';
        return catA.localeCompare(catB);
    });
    const addWeekendRows = (reports) => {
        const weekendRows = [];

        const daysInMonth = new Date(
            selectedYear,
            selectedMonth,
            0
        ).getDate();

        for (let day = 1; day <= daysInMonth; day++) {

            const date = new Date(
                selectedYear,
                selectedMonth - 1,
                day
            );

            const dayOfWeek = date.getDay();

            if (dayOfWeek === 0 || dayOfWeek === 6) {

                const dateString =
                    `${selectedYear}-${String(selectedMonth).padStart(2, '0')}-${String(day).padStart(2, '0')}`;

                const exists = reports.some(
                    report => report.date === dateString
                );

                if (!exists) {
                    weekendRows.push({
                        id: `weekend-${dateString}`,
                        date: dateString,
                        task_category: 'Weekend',
                        display_category: 'Weekend',
                        number_of_tasks: '',
                        time_spent: '',
                        meeting_count: '',
                        task_list: [],
                        isWeekend: true
                    });
                }
            }
        }

        return [
            ...reports,
            ...weekendRows
        ].sort((a, b) => {

            const dateCompare = parseDateInTimezone(a.date) - parseDateInTimezone(b.date);

            if (dateCompare !== 0) {
                return dateCompare;
            }

            const catA = a.display_category || a.task_category || '';
            const catB = b.display_category || b.task_category || '';
            return catA.localeCompare(catB);
        });
    };

    const addDailyTotalRows = (reports) => {
        const rows = [];

        let currentDate = null;
        let dailyWorkingHours = 0;
        let dailyMeetings = 0;
        let hasWorkData = false;

        const addTotalRow = () => {
            if (hasWorkData) {
                rows.push({
                    id: `total-${currentDate}`,
                    date: currentDate,
                    task_category: 'Daily Total',
                    working_hours_total: dailyWorkingHours,
                    meeting_total: dailyMeetings,
                    isTotal: true
                });
            }
        };

        reports.forEach((report, index) => {

            if (currentDate && currentDate !== report.date) {
                addTotalRow();

                dailyWorkingHours = 0;
                dailyMeetings = 0;
                hasWorkData = false;
            }

            currentDate = report.date;

            const isLeave =
                report.task_category === 'Holiday' ||
                report.task_category === 'PTO' ||
                report.task_category === 'Company Event';

            if (!report.isWeekend && !isLeave) {
                if (report.task_category === 'Meeting') {
                    dailyMeetings += Number(report.meeting_count || report.number_of_tasks || 0) * Number(report.time_spent || 0);
                } else {
                    dailyWorkingHours += Number(report.number_of_tasks || 0) * Number(report.time_spent || 0);
                }

                hasWorkData = true;
            }

            rows.push(report);

            // last record
            if (index === reports.length - 1) {
                addTotalRow();
            }
        });

        return rows;
    };
    const displayReports = addDailyTotalRows(
        addWeekendRows(groupedReports)
    );
    const categoryColors = [
        'rgba(5, 93, 71, 0.8)',
        'rgba(47, 143, 131, 0.8)',
        'rgba(52, 152, 219, 0.8)',
        'rgba(155, 89, 182, 0.8)',
        'rgba(230, 126, 34, 0.8)',
        'rgba(231, 76, 60, 0.8)',
        'rgba(241, 196, 15, 0.8)',
        'rgba(26, 188, 156, 0.8)',
    ];

    const categoryNames = [...taskCategories.map(cat => cat.name), 'Meeting'];

    const allReportCategories = Array.from(new Set([
        ...taskCategories.map(cat => cat.name),
        ...dailyReports.map(r => getReportCategory(r)).filter(c => c && !['Weekend', 'Daily Total', 'Holiday', 'PTO', 'Company Event'].includes(c)),
        'Meeting'
    ]));

    const initialCategoryMap = allReportCategories.reduce((acc, cat) => {
        acc[cat] = { tasks: 0, minutes: 0, actual: 0 };
        return acc;
    }, {});

    const categoryMap = groupedReports.reduce((acc, report) => {
        const cat = getReportCategory(report);
        if (!cat || cat === 'Weekend' || cat === 'Daily Total' || cat === 'PTO' || cat === 'Holiday' || cat === 'Company Event') return acc;
        if (!acc[cat]) acc[cat] = { tasks: 0, minutes: 0, actual: 0 };

        acc[cat].tasks += Number(report.number_of_tasks || 0);
        acc[cat].minutes += Number(report.number_of_tasks || 0) * Number(report.time_spent || 0);
        acc[cat].actual += Number(report.actual_time || 0);
        return acc;
    }, initialCategoryMap);

    const summaryReports = Object.keys(categoryMap).filter(task => task !== 'Meeting').map(task => ({
        task,
        totalTasks: categoryMap[task].tasks,
        totalTime: categoryMap[task].minutes,
        totalActualTime: categoryMap[task].actual > 0 ? Number((categoryMap[task].actual / 60).toFixed(2)) : 0
    })).sort((a, b) => b.totalTime - a.totalTime); // Sort by time spent descending

    const taskChartLabels = [];
    const taskChartCounts = [];
    const taskChartColors = [];

    const timeChartLabels = [];
    const timeChartMinutes = [];
    const timeChartColors = [];

    Object.keys(categoryMap).forEach((c, i) => {
        if (c === 'Meeting') return; // Skip Meeting in charts
        const color = categoryColors[i % categoryColors.length];

        if (categoryMap[c].tasks > 0) {
            taskChartLabels.push(c);
            taskChartCounts.push(categoryMap[c].tasks);
            taskChartColors.push(color);
        }

        if (categoryMap[c].minutes > 0) {
            timeChartLabels.push(c);
            timeChartMinutes.push(categoryMap[c].minutes);
            timeChartColors.push(color);
        }
    });

    const tasksPieChartData = {
        labels: taskChartLabels,
        datasets: [{
            data: taskChartCounts,
            backgroundColor: taskChartColors,
            borderWidth: 2,
            borderColor: isDarkMode() ? '#1a2421' : '#fff',
        }]
    };

    const tasksPieChartOptions = {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
            legend: {
                position: 'right',
                labels: { font: { family: 'Inter', size: 12 }, padding: 16 }
            },
            tooltip: {
                callbacks: { label: (ctx) => ` ${ctx.label}: ${ctx.parsed} tasks` },
                backgroundColor: '#08060d',
                padding: 10,
                cornerRadius: 8,
            }
        }
    };

    const pieChartData = {
        labels: timeChartLabels,
        datasets: [{
            data: timeChartMinutes,
            backgroundColor: timeChartColors,
            borderWidth: 2,
            borderColor: isDarkMode() ? '#1a2421' : '#fff',
        }]
    };

    const pieChartOptions = {
        responsive: true,
        maintainAspectRatio: false,
        plugins: {
            legend: {
                position: 'right',
                labels: { font: { family: 'Inter', size: 12 }, padding: 16 }
            },
            tooltip: {
                callbacks: { label: (ctx) => ` ${ctx.label}: ${ctx.parsed} mins` },
                backgroundColor: '#08060d',
                padding: 10,
                cornerRadius: 8,
            }
        }
    };

    const uniqueDates = [...new Set(activityData.map(a => a.date))].sort();

    const activityChartData = {
        labels: uniqueDates,
        datasets: [{
            label: 'Activities',
            data: activityData.map(a => {
                const startHours = a.start.getHours() + a.start.getMinutes() / 60;
                const endHours = a.end.getHours() + a.end.getMinutes() / 60;
                return {
                    x: [startHours, endHours],
                    y: a.date
                };
            }),
            backgroundColor: activityData.map((a, i) => categoryColors[i % categoryColors.length]),
            borderWidth: 1,
            borderColor: isDarkMode() ? '#1a2421' : '#fff',
            barPercentage: 1.0,
            categoryPercentage: 1.0,
        }]
    };

    const activityChartOptions = {
        indexAxis: 'y',
        responsive: true,
        maintainAspectRatio: false,
        scales: {
            x: {
                min: 6,
                max: 21,
                title: {
                    display: true,
                    text: 'Time (6 AM - 9 PM)'
                },
                ticks: {
                    callback: function(value) {
                        const hours = Math.floor(value);
                        const minutes = Math.round((value - hours) * 60);
                        const timeStr = `${hours.toString().padStart(2, '0')}:${minutes.toString().padStart(2, '0')}`;
                        return timeStr;
                    },
                    stepSize: 2
                }
            },
            y: {
                title: {
                    display: true,
                    text: 'Date'
                }
            }
        },
        plugins: {
            legend: {
                display: false
            },
            tooltip: {
                callbacks: {
                    label: function(context) {
                        const activity = activityData[context.dataIndex];
                        const category = activity.task_category === 'Others' && activity.sub_category
                            ? activity.sub_category
                            : activity.category;
                        const startTime = activity.time_added;
                        const endTime = activity.time_finished;
                        return [
                            `Category: ${category}`,
                            `Time: ${startTime} - ${endTime}`,
                            `Tasks: ${activity.number_of_tasks || 0}`
                        ];
                    }
                }
            }
        }
    };

    const exportDailyReport = async (reportType = 'dailyreport') => {
        const personName = (() => {
            if (selectedUser) {
                const u = users.find(u => String(u.id) === String(selectedUser));
                return u ? `${u.first_name}_${u.last_name}` : "User";
            }
            return currentUser ? `${currentUser.first_name}_${currentUser.last_name}` : "User";
        })();

        const monthName = new Date(selectedYear, selectedMonth - 1, 1).toLocaleString("en-US", {
            month: "short",
            timeZone: getTimezone()
        });

        const workbook = new ExcelJS.Workbook();

        // ---------- Shared styling ----------
        const mainGreen = 'FF065D48';
        const darkGreen = 'FF044334';
        const thin = { style: 'thin', color: { argb: 'FFD0D5DD' } };
        const borders = { top: thin, left: thin, bottom: thin, right: thin };
        const centerAlign = { horizontal: 'center', vertical: 'middle', wrapText: true };
        const leftAlign = { horizontal: 'left', vertical: 'middle', wrapText: true };
        const solid = (argb) => ({ type: 'pattern', pattern: 'solid', fgColor: { argb } });

        const setHdr = (row, colIdx, text, bg = mainGreen) => {
            const cell = row.getCell(colIdx);
            cell.value = text;
            cell.fill = solid(bg);
            cell.font = { bold: true, color: { argb: 'FFFFFFFF' }, size: 10, name: 'Calibri' };
            cell.alignment = centerAlign;
            cell.border = borders;
        };

        const formatLabel = (dateStr) => {
            const [year, month, day] = dateStr.split("-");
            // parseDateInTimezone builds this as a UTC-midnight marker for the
            // pure calendar date, not a real moment in any timezone - reading
            // it back via a real timezone like Alaska (UTC-9) shifts it into
            // the previous day, so every weekday label here would be off by
            // one (and month-name near month boundaries too).
            const dateObj = parseDateInTimezone(dateStr);
            return {
                dateObj,
                dateLabel: `${day}-${dateObj.toLocaleString("en-US", { month: "short", timeZone: 'UTC' })}-${String(year).slice(-2)}`,
                dayLabel: dateObj.toLocaleDateString("en-US", { weekday: "long", timeZone: 'UTC' })
            };
        };

        const excluded = ['Weekend', 'Daily Total', 'Holiday', 'PTO', 'Company Event'];

        // ---------- 1. DAILY REPORT ----------
        const buildDailyReport = () => {
            const ws = workbook.addWorksheet("Daily Report");
            ws.columns = [
                { key: 'date', width: 14 },
                { key: 'day', width: 13 },
                { key: 'task', width: 36 },
                { key: 'count', width: 12 },
                { key: 'time', width: 18 },
                { key: 'actual', width: 22 },
                { key: 'start', width: 14 },
                { key: 'end', width: 14 },
                { key: 'working', width: 22 },
                { key: 'meeting', width: 24 },
                { key: 'description', width: 40 },
            ];

            const row1 = ws.getRow(1);
            row1.height = 28;
            ['Date', 'Day', 'Tasks', '# of Tasks', 'Time Spent (mins)', 'Actual Time Spent (mins)', 'Start Time', 'End Time', 'Working Hours (mins)', 'Meetings/Training (mins)', 'Description']
                .forEach((h, i) => setHdr(row1, i + 1, h));

            let currentRow = 2;

            displayReports.forEach(report => {
                const isWeekend = report.isWeekend;
                const isLeave =
                    report.task_category === "Holiday" ||
                    report.task_category === "PTO" ||
                    report.task_category === "Company Event";
                const isDailyTotal = report.isTotal || report.task_category === "Daily Total";

                const r = ws.getRow(currentRow);
                r.height = 20;

                if (isDailyTotal) {
                    r.getCell(3).value = "Daily Total";
                    r.getCell(7).value = report.working_hours_total ?? "";
                    r.getCell(8).value = report.meeting_total ?? "";

                    for (let c = 1; c <= 11; c++) {
                        const cell = r.getCell(c);
                        cell.font = { bold: true, size: 10, name: 'Calibri' };
                        cell.fill = solid('FFD1FAE5');
                        cell.border = borders;
                        cell.alignment = c >= 4 ? centerAlign : leftAlign;
                    }
                    currentRow++;
                    return;
                }

                const { dateLabel, dayLabel } = formatLabel(report.date);

                if (isWeekend) {
                    r.getCell(1).value = dateLabel;
                    r.getCell(2).value = dayLabel;
                    r.getCell(3).value = "Weekend";

                    for (let c = 1; c <= 11; c++) {
                        const cell = r.getCell(c);
                        cell.fill = solid('FFF2F4F7');
                        cell.border = borders;
                        cell.font = { size: 10, name: 'Calibri' };
                        cell.alignment = c <= 2 ? centerAlign : leftAlign;
                    }
                    currentRow++;
                } else if (isLeave) {
                    r.getCell(1).value = dateLabel;
                    r.getCell(2).value = dayLabel;
                    r.getCell(3).value = report.task_category + (report.task_list?.[0] ? ` - ${report.task_list[0]}` : "");

                    for (let c = 1; c <= 11; c++) {
                        const cell = r.getCell(c);
                        cell.fill = solid('FFE8F8F5');
                        cell.border = borders;
                        cell.font = { size: 10, name: 'Calibri' };
                        cell.alignment = c <= 2 ? centerAlign : leftAlign;
                    }
                    currentRow++;
                } else {
                    const numTasks = Number(report.number_of_tasks || 0);
                    const timeSpent = Number(report.time_spent || 0);
                    const isMeeting = report.task_category === "Meeting";

                    const actMins = canSeeActualTime() && report.actual_time && Number(report.actual_time) > 0 ? Number((Number(report.actual_time) / 60).toFixed(2)) : "";
                    r.getCell(1).value = dateLabel;
                    r.getCell(2).value = dayLabel;
                    r.getCell(3).value = getReportCategory(report);
                    r.getCell(4).value = numTasks || "";
                    r.getCell(5).value = timeSpent || "";
                    r.getCell(6).value = isMeeting ? "" : actMins;
                    r.getCell(7).value = isMeeting ? "" : (numTasks * timeSpent || "");
                    r.getCell(8).value = isMeeting
                        ? (Number(report.meeting_count || 0) * timeSpent || "")
                        : "";
                    r.getCell(11).value = canSeeActualTime() ? (report.description || "") : "";

                    for (let c = 1; c <= 11; c++) {
                        const cell = r.getCell(c);
                        cell.border = borders;
                        cell.font = { size: 10, name: 'Calibri' };
                        cell.alignment = (c <= 2 || c >= 4) && c !== 11 ? centerAlign : leftAlign;
                    }
                    currentRow++;

                    if (Array.isArray(report.task_list) && report.task_list.length > 0) {
                        report.task_list.forEach(item => {
                            if (!item) return;
                            const itemRow = ws.getRow(currentRow);
                            itemRow.height = 18;
                            itemRow.getCell(3).value = item;

                            for (let c = 1; c <= 11; c++) {
                                const cell = itemRow.getCell(c);
                                cell.border = borders;
                                cell.font = { size: 9, italic: true, color: { argb: 'FF475467' }, name: 'Calibri' };
                                cell.fill = solid('FFFAFAFA');
                                cell.alignment = c === 3 ? leftAlign : centerAlign;
                            }
                            currentRow++;
                        });
                    }
                }
            });

            ws.views = [{ state: 'frozen', xSplit: 0, ySplit: 1 }];
        };

        // ---------- 2. SUMMARY OF TASKS ----------
        const buildSummaryReport = () => {
            const ws = workbook.addWorksheet("Summary of Tasks");
            ws.columns = [
                { key: 'task', width: 34 },
                { key: 'total_tasks', width: 22 },
                { key: 'total_time', width: 26 },
                { key: 'total_actual', width: 26 },
            ];

            const row1 = ws.getRow(1);
            row1.height = 28;
            setHdr(row1, 1, 'List of Task');
            setHdr(row1, 2, 'Total # of Tasks Done');
            setHdr(row1, 3, 'Total Time Spent (mins)');
            setHdr(row1, 4, 'Total Actual Time (mins)');

            summaryReports.forEach((summary, idx) => {
                const r = ws.getRow(2 + idx);
                r.getCell(1).value = summary.task;
                r.getCell(2).value = summary.totalTasks || 0;
                r.getCell(3).value = summary.totalTime || 0;
                r.getCell(4).value = canSeeActualTime() ? (summary.totalActualTime || 0) : "";

                [1, 2, 3, 4].forEach(c => {
                    const cell = r.getCell(c);
                    cell.border = borders;
                    cell.font = { size: 10, name: 'Calibri' };
                    cell.fill = solid('FFFFFFFF');
                    cell.alignment = c === 1 ? leftAlign : centerAlign;
                });
            });

            // Total row (matches the on-screen table)
            const totalRow = ws.getRow(2 + summaryReports.length);
            const totalActual = summaryReports.reduce((s, i) => s + (Number(i.totalActualTime) || 0), 0);
            totalRow.getCell(1).value = 'Total';
            totalRow.getCell(2).value = summaryReports.reduce((s, i) => s + i.totalTasks, 0);
            totalRow.getCell(3).value = summaryReports.reduce((s, i) => s + i.totalTime, 0);
            totalRow.getCell(4).value = Number(totalActual.toFixed(2));
            [1, 2, 3, 4].forEach(c => {
                const cell = totalRow.getCell(c);
                cell.border = borders;
                cell.font = { bold: true, size: 10, name: 'Calibri' };
                cell.fill = solid('FFD1FAE5');
                cell.alignment = c === 1 ? leftAlign : centerAlign;
            });

            ws.views = [{ state: 'frozen', xSplit: 0, ySplit: 1 }];
        };

        // ---------- 3. ITEMS PER TASK ----------
        const buildItemsReport = () => {
            const ws = workbook.addWorksheet("Items per Task");

            const seenCats = new Set();
            const catTaskTotals = {};
            groupedReports.forEach(r => {
                const cat = getReportCategory(r);
                if (cat && !excluded.includes(cat)) {
                    seenCats.add(cat);
                    catTaskTotals[cat] = (catTaskTotals[cat] || 0) + Number(r.number_of_tasks || 0);
                }
            });
            let dynamicCategories = Array.from(seenCats).sort(
                (a, b) => (catTaskTotals[b] || 0) - (catTaskTotals[a] || 0)
            );
            if (dynamicCategories.length === 0) {
                dynamicCategories = [...allReportCategories];
            }

            const columns = [];
            dynamicCategories.forEach((cat, idx) => {
                columns.push(
                    { key: `p3_${idx}_date`, width: 14 },
                    { key: `p3_${idx}_item`, width: 32 },
                    { key: `p3_${idx}_cnt`, width: 12 },
                    { key: `p3_${idx}_time`, width: 20 }
                );
            });
            ws.columns = columns;

            const row1 = ws.getRow(1);
            row1.height = 28;
            const row2 = ws.getRow(2);
            row2.height = 24;

            dynamicCategories.forEach((cat, i) => {
                const startCol = 1 + (i * 4);
                setHdr(row1, startCol, 'Date');
                setHdr(row1, startCol + 1, 'Items per Task');
                setHdr(row1, startCol + 2, '# of Tasks');
                setHdr(row1, startCol + 3, 'Working Hours (mins)');

                setHdr(row2, startCol, '', darkGreen);
                setHdr(row2, startCol + 1, cat, darkGreen);
                setHdr(row2, startCol + 2, '', darkGreen);
                setHdr(row2, startCol + 3, '', darkGreen);
            });

            dynamicCategories.forEach((cat, catIdx) => {
                const startCol = 1 + (catIdx * 4);
                let p3Row = 3;

                groupedReports.forEach(report => {
                    if (getReportCategory(report) !== cat) return;
                    if (!Array.isArray(report.task_list) || report.task_list.length === 0) return;

                    const { dateLabel } = formatLabel(report.date);
                    const numTasks = Number(report.number_of_tasks || 0);
                    const timeSpent = Number(report.time_spent || 0);
                    const isMeeting = report.task_category === "Meeting";
                    const workingHours = isMeeting ? "" : (numTasks * timeSpent || "");

                    report.task_list.forEach((item, itemIdx) => {
                        const targetRow = ws.getRow(p3Row);

                        targetRow.getCell(startCol).value = itemIdx === 0 ? dateLabel : "";
                        targetRow.getCell(startCol + 1).value = item;
                        targetRow.getCell(startCol + 2).value = itemIdx === 0 ? (numTasks || "") : "";
                        targetRow.getCell(startCol + 3).value = itemIdx === 0 ? (workingHours || "") : "";

                        for (let c = 0; c < 4; c++) {
                            const cell = targetRow.getCell(startCol + c);
                            cell.border = borders;
                            cell.font = { size: 10, name: 'Calibri' };
                            cell.fill = solid('FFFFFFFF');
                            cell.alignment = c === 1 ? leftAlign : centerAlign;
                        }
                        p3Row++;
                    });
                });
            });

            ws.views = [{ state: 'frozen', xSplit: 0, ySplit: 2 }];
        };

        // ---------- Pick what to export ----------
        let filePrefix;
        switch (reportType) {
            case 'summaryreport':
                buildSummaryReport();
                filePrefix = 'Summary_of_Task';
                break;
            case 'itemsreport':
                buildItemsReport();
                filePrefix = 'Items_per_Task';
                break;
            case 'dailyreport':
            default:
                buildDailyReport();
                filePrefix = 'Daily_Report';
                break;
        }

        const output = await workbook.xlsx.writeBuffer();
        saveAs(
            new Blob([output]),
            `${filePrefix}_${personName}_${monthName}_${selectedYear}.xlsx`
        );
    };

    const formatDate = (date) => {
        if (!date) return '';

        const [year, month, day] = date.split('-');
        // parseDateInTimezone builds this as a UTC-midnight marker for the
        // pure calendar date, not a real moment in any timezone - reading it
        // back via a real timezone like Alaska (UTC-9) can shift it into the
        // previous day (and, on the 1st of a month, the previous month).
        const dateObj = parseDateInTimezone(date);
        const monthName = dateObj.toLocaleString('en-US', {
            month: 'long',
            timeZone: 'UTC'
        });

        return `${day}-${monthName}-${year.slice(2)}`;
    };

    const itemsReportColumns = [
        { key: 'date', label: 'Date' },
        ...allReportCategories.flatMap(category => [
            {
                key: `${category}_tasks`,
                label: `${category}`
            },
            ...(category !== 'Meeting' ? [{
                key: `${category}_count`,
                label: `# of Task`
            }] : []),
            {
                key: `${category}_time`,
                label: `Working Hours(mins)`
            }
        ])
    ];

    const filteredReports = Object.values(
        (dailyReports ?? [])
            .filter(report => report.task_category !== 'Holiday')
            .reduce((acc, report) => {
                if (!acc[report.date]) {
                    acc[report.date] = {
                        date: formatDate(report.date),
                    };

                    allReportCategories.forEach(category => {
                        acc[report.date][`${category}_tasks`] = [];
                        if (category !== 'Meeting') {
                            acc[report.date][`${category}_count`] = 0;
                        }
                        acc[report.date][`${category}_time`] = 0;
                    });
                }

                const category = getReportCategory(report);

                if (acc[report.date][`${category}_tasks`]) {
                    acc[report.date][`${category}_tasks`].push(
                        ...(report.task_list ?? [])
                    );

                    if (category !== 'Meeting') {
                        acc[report.date][`${category}_count`] +=
                            Number(report.number_of_tasks) || 0;
                    }

                    acc[report.date][`${category}_time`] +=
                        Number(report.time_spent) || 0;
                }

                return acc;
            }, {})
    );
    const getColumnClass = (key) => {
        if (key === 'date') return 'fitcell';
        return '';
    };

    useEffect(() => {
        const updateScrollbarWidth = () => {
            if (tableContainerRef.current && scrollContentRef.current) {
                const table = tableContainerRef.current.querySelector('table');
                if (table) {
                    scrollContentRef.current.style.width = `${table.scrollWidth}px`;
                }
            }
        };

        // Use requestAnimationFrame to ensure DOM is fully updated
        requestAnimationFrame(() => {
            updateScrollbarWidth();
        });

        const observer = new MutationObserver(() => {
            requestAnimationFrame(updateScrollbarWidth);
        });
        if (tableContainerRef.current) {
            observer.observe(tableContainerRef.current, { childList: true, subtree: true });
        }

        window.addEventListener('resize', updateScrollbarWidth);

        return () => {
            observer.disconnect();
            window.removeEventListener('resize', updateScrollbarWidth);
        };
    }, [filteredReports]);

    useEffect(() => {
        if (topScrollbarRef.current && tableContainerRef.current) {
            const syncScroll = () => {
                if (topScrollbarRef.current && tableContainerRef.current) {
                    topScrollbarRef.current.scrollLeft = tableContainerRef.current.scrollLeft;
                }
            };
            tableContainerRef.current.addEventListener('scroll', syncScroll);
            return () => {
                if (tableContainerRef.current) {
                    tableContainerRef.current.removeEventListener('scroll', syncScroll);
                }
            };
        }
    }, []);

    const handleTopScroll = (e) => {
        if (tableContainerRef.current) {
            tableContainerRef.current.scrollLeft = e.target.scrollLeft;
        }
    };

    const renderItemsReportTable = () => {

        if (filteredReports.length === 0) {
            return (
                <div className="text-center text-muted py-4">
                    No items report data available
                </div>
            );
        }

        return (
            <div>
                <div
                    ref={topScrollbarRef}
                    className="scrollbar-top"
                    style={{
                        overflowX: 'auto',
                        overflowY: 'hidden',
                        marginBottom: '0px',
                        height: '17px',
                        width: '100%',
                        position: 'relative',
                        zIndex: 1,
                        backgroundColor: isDarkMode() ? '#1a2421' : '#f8f9fa'
                    }}
                    onScroll={handleTopScroll}
                >
                    <div
                        ref={scrollContentRef}
                        style={{ height: '1px', pointerEvents: 'none' }}
                    ></div>
                </div>
                <div
                    ref={tableContainerRef}
                    className="table-responsive"
                    style={{ marginTop: '0px' }}
                >
                    <table className="table table-hover table-bordered table-striped font-12">
                        <thead className="table-light">
                            <tr>
                                {itemsReportColumns.map(col => (
                                    <th className='main-background text-white fitcell' key={col.key}>{col.label}</th>
                                ))}
                            </tr>
                        </thead>
                        <tbody>
                            {filteredReports.map(report => (
                                <tr key={report.date}>
                                    {itemsReportColumns.map(col => {
                                        const value = report[col.key];

                                        // Task list columns
                                        if (Array.isArray(value)) {
                                            return (
                                                <td key={col.key}>
                                                    {value.length > 0 &&
                                                        value.map((task, index) => (
                                                            <div key={index}>{task}</div>
                                                        ))}
                                                </td>
                                            );
                                        }

                                        // Count/time columns
                                        const isCategoryValue =
                                            col.key.endsWith('_count') ||
                                            col.key.endsWith('_time');

                                        const taskKey = col.key.replace(/_(count|time)$/, '_tasks');

                                        return (
                                            <td key={col.key} className={`${getColumnClass(col.key)} middle`}>
                                                {isCategoryValue && report[taskKey]?.length === 0
                                                    ? ''
                                                    : value}
                                            </td>
                                        );
                                    })}
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>
            </div>
        );
    };

    return (
        <div className="px-4 mt-4">
            <div className="card shadow-sm">
                <div className="card-body">

                    <div className="d-flex flex-column flex-md-row align-items-start align-items-md-center justify-content-between gap-3 p-3 bg-light rounded shadow-sm">
                        <h3 className="mb-0">Daily Reports</h3>

                        <div className="d-flex flex-column flex-sm-row gap-2 w-100">
                            {(role === 'admin' || role === 'viewer' || role === 'hr' || role === 'supervisor') && (
                                <select
                                    className="form-select flex-fill"
                                    value={selectedUser}
                                    onChange={e => {
                                        setDailyReports([]);
                                        setSelectedUser(e.target.value);
                                    }}
                                >
                                    <option value="">Select User</option>

                                    {users.map(user => (
                                        <option key={user.id} value={user.id}>
                                            {user.first_name} {user.last_name}
                                        </option>
                                    ))}
                                </select>
                            )}

                            <select
                                className="form-select flex-fill"
                                value={selectedMonth}
                                onChange={e => setSelectedMonth(Number(e.target.value))}
                            >
                                {months.map(month => (
                                    <option key={month.value} value={month.value}>
                                        {month.label}
                                    </option>
                                ))}
                            </select>

                            <select
                                className="form-select flex-fill"
                                value={selectedYear}
                                onChange={e => setSelectedYear(Number(e.target.value))}
                            >
                                {Array.from({ length: 4 }, (_, i) => 2025 + i).map(year => (
                                    <option key={year} value={year}>
                                        {year}
                                    </option>
                                ))}
                            </select>
                        </div>
                    </div>


                    <ul className="nav nav-tabs custom-report-tabs mt-3" id="reportTabs" role="tablist">
                        <li className="nav-item" role="presentation">
                            <button
                                className="nav-link active"
                                id="daily-tab"
                                data-bs-toggle="tab"
                                data-bs-target="#daily-report"
                                type="button"
                                role="tab"
                                aria-selected="true"
                            >
                                Daily Report
                            </button>
                        </li>

                        <li className="nav-item" role="presentation">
                            <button
                                className="nav-link"
                                id="summary-tab"
                                data-bs-toggle="tab"
                                data-bs-target="#summary-report"
                                type="button"
                                role="tab"
                            >
                                Summary of Task
                            </button>
                        </li>

                        <li className="nav-item" role="presentation">
                            <button
                                className="nav-link"
                                id="items-tab"
                                data-bs-toggle="tab"
                                data-bs-target="#items-report"
                                type="button"
                                role="tab"
                            >
                                Items per Task
                            </button>
                        </li>
                        {canSeeActualTime() && (
                        <li className="nav-item" role="presentation">
                            <button
                                className="nav-link"
                                id="user-activity-tab"
                                data-bs-toggle="tab"
                                data-bs-target="#user-activity-report"
                                type="button"
                                role="tab"
                            >
                                User Activity
                            </button>
                        </li>
                        )}
                    </ul>


                    <div className="tab-content" id="reportTabsContent">
                        <div className="tab-pane fade show active" id="daily-report" role="tabpanel">
                            <div className="d-flex justify-content-end mt-3 me-2">
                                {dailyReports.length === 0 || role === 'viewer' ? null : (
                                    <button onClick={() => exportDailyReport('dailyreport')} className="btn btn-primary btn-sm">
                                        <i className="bi bi-file-earmark-excel"></i> Export to Excel
                                    </button>
                                )}
                            </div>
                            <div className="table-responsive">
                                {loading ? (
                                    <div className="text-center py-5">
                                        <div className="spinner-border text-primary" role="status">
                                            <span className="visually-hidden">Loading...</span>
                                        </div>
                                        <p className="mt-2">Loading reports...</p>
                                    </div>
                                ) : dailyReports.length === 0 ? (
                                    <div className="text-center py-5">
                                        <p className="text-muted">No reports available for the selected period.</p>
                                    </div>
                                ) : (
                                    <table className="table table-bordered table-striped table-hover table-sm mt-3 font-12">
                                        <thead>
                                            <tr className='middle'>
                                                <th className='main-background text-white py-2'>Date</th>
                                                <th className='main-background text-white py-2'>Day</th>
                                                <th className='main-background text-white py-2'>Task</th>
                                                <th className='main-background text-white py-2'># of Task</th>
                                                <th className='main-background text-white py-2'>{canSeeActualTime() ? 'Time Spent(mins)' : 'Standard Time(mins)'}</th>
                                                {role !== 'viewer' && canSeeActualTime() && (
                                                    <th className='main-background text-white py-2'>Actual Time Spent(mins)</th>
                                                )}
                                                <th className='main-background text-white py-2'>Working Hours(mins)</th>
                                                <th className='main-background text-white py-2'>Meeting Trainings(mins)</th>
                                                {canSeeActualTime() && <th className='main-background text-white py-2'>Description</th>}
                                                {canEdit && (
                                                    <th className='main-background text-white py-2 text-center' style={{ width: '120px' }}>Action</th>
                                                )}
                                            </tr>
                                        </thead>

                                        <tbody>
                                            {
                                                displayReports.map((report, index) => {
                                                    if (report.isTotal) {
                                                        const totalMins = Number(report.working_hours_total || 0) + Number(report.meeting_total || 0);
                                                        const pct = Math.round((totalMins / 450) * 100);

                                                        let badgeClass = 'bg-success text-white';
                                                        let statusLabel = 'Full Shift';

                                                        if (totalMins < 450) {
                                                            badgeClass = 'bg-warning text-dark';
                                                            statusLabel = 'Under 7.5h';
                                                        } else if (totalMins > 540) {
                                                            badgeClass = 'bg-danger text-white';
                                                            statusLabel = totalMins > 540 ? 'Over 7.5h (Check)' : 'Overtime';
                                                        }
                                                        const workHrs = Math.floor(Number(report.working_hours_total || 0) / 60);
                                                        const workMins = Number(report.working_hours_total || 0) % 60;
                                                        const meetHrs = Math.floor(Number(report.meeting_total || 0) / 60);
                                                        const meetMins = Number(report.meeting_total || 0) % 60;

                                                        return (
                                                            <tr key={report.id} className="fw-bold table-success middle" style={{ backgroundColor: isDarkMode() ? '#1f2b28' : '#f0fdf4' }}>
                                                                <td></td>
                                                                <td></td>
                                                                <td>
                                                                    <div className="d-flex align-items-center justify-content-center gap-2">
                                                                        <span>Daily Total</span>
                                                                        <span className={`badge ${badgeClass} rounded-pill px-2 py-1`} style={{ fontSize: '0.72rem', fontWeight: 600 }}>
                                                                            {statusLabel} ({pct}%)
                                                                        </span>
                                                                    </div>
                                                                </td>
                                                                <td></td>
                                                                <td></td>
                                                                {role !== 'viewer' && canSeeActualTime() && <td></td>}
                                                                <td>
                                                                    <div>
                                                                        <span>{report.working_hours_total}</span>
                                                                        <small className="text-muted d-block fw-normal fs-075">
                                                                            {workHrs > 0 ? `${workHrs}h ` : ''}{workMins}m
                                                                        </small>
                                                                    </div>
                                                                </td>
                                                                <td>
                                                                    <div>
                                                                        <span>{report.meeting_total || 0}</span>
                                                                        {Number(report.meeting_total || 0) > 0 && (
                                                                            <small className="text-muted d-block fw-normal fs-075">
                                                                                {meetHrs > 0 ? `${meetHrs}h ` : ''}{meetMins}m
                                                                            </small>
                                                                        )}
                                                                    </div>
                                                                </td>
                                                                {canSeeActualTime() && <td></td>}
                                                                {canEdit && <td></td>}
                                                            </tr>
                                                        );
                                                    }
                                                    // report.date is an unambiguous "YYYY-MM-DD" calendar date; parse its
                                                    // components directly rather than through a Date object, since
                                                    // Date.getDate()/getFullYear() read the browser's own local
                                                    // timezone and would shift the day when it differs from Anchorage.
                                                    const [dYear, dMonth, dDay] = report.date.split('-').map(Number);
                                                    const date = new Date(Date.UTC(dYear, dMonth - 1, dDay));
                                                    const previousReport = displayReports[index - 1];
                                                    const showDate =
                                                        !previousReport ||
                                                        previousReport.date !== report.date;
                                                    const isLeave =
                                                        report.task_category === 'Holiday' ||
                                                        report.task_category === 'PTO' ||
                                                        report.task_category === 'Company Event';
                                                    const isMeeting = report.task_category === 'Meeting';
                                                    const displayCat = getReportCategory(report);
                                                    const rowKey = `${report.date}-${displayCat}-${report.id || index}`;
                                                    const actualTime = report.actual_time && Number(report.actual_time) > 0 ? Number((Number(report.actual_time) / 60).toFixed(2)) : '';
                                                    return (
                                                        <tr key={rowKey} className={`
                                                            ${report.isWeekend ? "table-warning" : ""}
                                                            ${isLeave ? "table-info" : ""}
                                                            middle
                                                        `}>
                                                            <td>
                                                                {showDate &&
                                                                    `${dDay}-${date.toLocaleString(
                                                                        'en-US',
                                                                        { month: 'short', timeZone: 'UTC' }
                                                                    )}-${String(dYear).slice(-2)}`
                                                                }
                                                            </td>

                                                            <td>
                                                                {showDate &&
                                                                    date.toLocaleDateString(
                                                                        'en-US',
                                                                        { weekday: 'long', timeZone: 'UTC' }
                                                                    )
                                                                }
                                                            </td>
                                                            <td>
                                                                <div>
                                                                    {displayCat}
                                                                    {(report.task_category === 'Holiday' || report.task_category === 'Company Event') && report.task_list?.[0] ? ` - ${report.task_list[0]}` : ''}
                                                                    {Number(report.is_paused) === 1 && (
                                                                        <span className="badge bg-warning text-dark ms-1" style={{ fontSize: '0.7rem' }}>
                                                                            Paused
                                                                        </span>
                                                                    )}
                                                                </div>

                                                                {!report.isWeekend &&
                                                                    !isLeave &&
                                                                    report.task_list &&
                                                                    report.task_list.length > 0 &&
                                                                    report.number_of_tasks > 0 && (
                                                                        <>
                                                                            <button type="button"
                                                                                className="btn btn-sm btn-outline-success mt-2"
                                                                                onClick={() =>
                                                                                    toggleTaskList(rowKey)
                                                                                }
                                                                            >
                                                                                {expandedRows[rowKey]
                                                                                    ? 'Hide Tasks'
                                                                                    : `Show Tasks (${report.task_list.length})`
                                                                                }
                                                                            </button>


                                                                            {expandedRows[rowKey] && (
                                                                                <ul className="mt-2 mb-0 ps-3">
                                                                                    {report.task_list.map((task, i) => (
                                                                                        <li key={`${task}-${i}`}>
                                                                                            {task}
                                                                                        </li>
                                                                                    ))}
                                                                                </ul>
                                                                            )}
                                                                        </>
                                                                    )
                                                                }
                                                            </td>

                                                            <td>{isLeave || report.number_of_tasks === 0 ? '' : report.number_of_tasks}</td>

                                                            <td>{isLeave || report.number_of_tasks === 0 ? '' : report.time_spent}</td>
                                                            {role !== 'viewer' && canSeeActualTime() && (
                                                                <td>{isLeave || report.number_of_tasks === 0 || report.number_of_tasks === '' ? '' : actualTime}</td>
                                                            )}

                                                            <td>
                                                                {isLeave || report.number_of_tasks === 0 || isMeeting
                                                                    ? ''
                                                                    : (Number(report.number_of_tasks || 0) * Number(report.time_spent || 0) || '')
                                                                }
                                                            </td>

                                                            <td>{isMeeting ? (Number(report.meeting_count || 0) * Number(report.time_spent || 0) || '') : (report.meeting_count || '')}</td>
                                                            {canSeeActualTime() && <td>{report.description || ''}</td>}
                                                            {canEdit && (
                                                                <td className="text-center align-middle">
                                                                    {report.id && !report.isWeekend ? (
                                                                        <div className="d-flex justify-content-center gap-1">
                                                                            {Number(report.is_paused) === 1 && (
                                                                                <button
                                                                                    type="button"
                                                                                    className="btn btn-sm btn-outline-warning py-0 px-2 fs-08"
                                                                                    title="Resume Paused Task"
                                                                                    onClick={() => navigate(`/new_data?resume=${report.id}`)}
                                                                                >
                                                                                    <i className="bi bi-play-circle me-1"></i>Resume
                                                                                </button>
                                                                            )}
                                                                            <button
                                                                                type="button"
                                                                                className="btn btn-sm btn-outline-primary py-0 px-2 fs-08"
                                                                                title="Edit Report"
                                                                                onClick={() => handleEdit(report)}
                                                                            >
                                                                                <i className="bi bi-pencil-square me-1"></i>Edit
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                className="btn btn-sm btn-outline-danger py-0 px-2 fs-08"
                                                                                title="Delete Report"
                                                                                onClick={() => handleDelete(report)}
                                                                            >
                                                                                <i className="bi bi-trash"></i>
                                                                            </button>
                                                                        </div>
                                                                    ) : null}
                                                                </td>
                                                            )}
                                                        </tr>
                                                    );
                                                })
                                            }
                                        </tbody>
                                    </table>
                                )}
                            </div>
                        </div>

                        <div className="tab-pane fade" id="summary-report" role="tabpanel">
                            <div className="d-flex justify-content-end mt-3 me-2">
                                {dailyReports.length === 0 || role === 'viewer' ? null : (
                                    <button onClick={() => exportDailyReport('summaryreport')} className="btn btn-primary btn-sm">
                                        <i className="bi bi-file-earmark-excel"></i> Export to Excel
                                    </button>
                                )}
                            </div>
                            <div className="p-3">
                                {dailyReports.length > 0 && (taskChartLabels.length > 0 || timeChartLabels.length > 0) && (
                                    <div className="row g-4 mb-4">
                                        <div className="col-md-6">
                                            <div className="card shadow-sm border-0 rounded-4 h-100 card-offwhite">
                                                <div className="card-body p-4">
                                                    <div className="d-flex justify-content-between align-items-center mb-3">
                                                        <h6 className="fw-bold mb-0 text-ink">Total Tasks by Category</h6>
                                                        <span className="badge badge-soft-green">
                                                            {taskChartCounts.reduce((a, b) => a + b, 0)} total tasks
                                                        </span>
                                                    </div>
                                                    <div className="h-280">
                                                        <Pie data={tasksPieChartData} options={tasksPieChartOptions} />
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                        <div className="col-md-6">
                                            <div className="card shadow-sm border-0 rounded-4 h-100 card-offwhite">
                                                <div className="card-body p-4">
                                                    <div className="d-flex justify-content-between align-items-center mb-3">
                                                        <h6 className="fw-bold mb-0 text-ink">{canSeeActualTime() ? 'Time Spent by Category' : 'Standard Time by Category'}</h6>
                                                        <span className="badge badge-soft-green">
                                                            {timeChartMinutes.reduce((a, b) => a + b, 0)} total mins
                                                        </span>
                                                    </div>
                                                    <div className="h-280">
                                                        <Pie data={pieChartData} options={pieChartOptions} />
                                                    </div>
                                                </div>
                                            </div>
                                        </div>
                                    </div>
                                )}

                                <table className="table table-bordered table-striped table-hover table-sm font-12">

                                    <thead>
                                        <tr>
                                            <th className='main-background text-white py-2'>List of Task</th>
                                            <th className='main-background text-white py-2'>Total # of Task Done</th>
                                            <th className='main-background text-white py-2'>{canSeeActualTime() ? 'Total Time Spent (mins)' : 'Total Standard Time (mins)'}</th>
                                            {role !== 'viewer' && canSeeActualTime() && (
                                                <th className='main-background text-white py-2'>Total Actual Time Spent (mins)</th>
                                            )}
                                        </tr>
                                    </thead>

                                    <tbody>
                                        {summaryReports.map((item, index) => (

                                            <tr key={index}>
                                                <td>{item.task}</td>
                                                <td>{item.totalTasks}</td>
                                                <td>{item.totalTime}</td>
                                                {role !== 'viewer' && canSeeActualTime() && <td>{item.totalActualTime}</td>}
                                            </tr>

                                        ))}

                                        <tr className="fw-bold table-secondary">

                                            <td> Total </td>

                                            <td>
                                                {
                                                    summaryReports.reduce(
                                                        (sum, item) =>
                                                            sum + item.totalTasks,
                                                        0
                                                    )
                                                }
                                            </td>

                                            <td>
                                                {
                                                    summaryReports.reduce(
                                                        (sum, item) =>
                                                            sum + item.totalTime,
                                                        0
                                                    )
                                                }
                                            </td>
                                            {role !== 'viewer' && canSeeActualTime() && (
                                                <td>
                                                    {
                                                        Number(summaryReports.reduce(
                                                            (sum, item) =>
                                                                sum + (Number(item.totalActualTime) || 0),
                                                            0
                                                        ).toFixed(2))
                                                    }
                                                </td>
                                            )}

                                        </tr>

                                    </tbody>

                                </table>

                            </div>

                        </div>

                        <div className="tab-pane fade" id="items-report" role="tabpanel">
                            <div className="d-flex justify-content-end mt-3 me-2 mb-2">
                                {dailyReports.length === 0 || role === 'viewer' ? null : (
                                    <button onClick={() => exportDailyReport('itemsreport')} className="btn btn-primary btn-sm">
                                        <i className="bi bi-file-earmark-excel"></i> Export to Excel
                                    </button>
                                )}
                            </div>
                            <div className="row">
                                {renderItemsReportTable()}
                            </div>
                        </div>
                        <div className="tab-pane fade" id="user-activity-report" role="tabpanel">
                            <div className="row">
                                <div className="col-12">
                                    <div className="card shadow-sm border-0 rounded-4 card-offwhite">
                                        <div className="card-body p-4">
                                            <h6 className="fw-bold mb-3 text-ink">
                                                User Activity Timeline (6 AM - 9 PM)
                                            </h6>
                                            {activityData.length > 0 ? (
                                                <div className="h-400">
                                                    <Bar data={activityChartData} options={activityChartOptions} />
                                                </div>
                                            ) : (
                                                <div className="text-center py-5">
                                                    <p className="text-muted">No activity data available for the selected period.</p>
                                                </div>
                                            )}
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </div>
                        
                    </div>
                </div>
            </div>
        </div>
    );
};

export default ViewReport;
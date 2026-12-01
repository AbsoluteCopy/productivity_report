import React, { useEffect, useState, useCallback } from "react";
import axios from "axios";
import Swal from "sweetalert2";
import DataTable from "react-data-table-component";
import API_BASE_URL from "../config";
import { getTimezone } from '../utils/dateUtils';

const API_URL = `${API_BASE_URL}/task-categories/`;
const GROUPS_URL = `${API_BASE_URL}/category-groups/`;

const EMPTY_CATEGORY = {
    name: "",
    status: "active",
    company: "",
    default_time: "",
    repeatable: 0,
    group_id: "",
};

const customStyles = {
    rows: {
        style: {
            minHeight: "70px",
        },
    },
    cells: {
        style: {
            whiteSpace: "normal",
            wordBreak: "break-word",
            overflowWrap: "break-word",
        },
    },
};


const ManageTaskCategory = () => {

    const [categories, setCategories] = useState([]);
    const [formData, setFormData] = useState(EMPTY_CATEGORY);
    const [editingId, setEditingId] = useState(null);
    const [search, setSearch] = useState("");
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [currentUser, setCurrentUser] = useState(null);
    const [groups, setGroups] = useState([]);
    const [groupFilter, setGroupFilter] = useState("all");
    const [groupName, setGroupName] = useState("");
    const [editingGroupId, setEditingGroupId] = useState(null);
    const [groupSaving, setGroupSaving] = useState(false);

    const authConfig = () => ({ headers: { Authorization: `Bearer ${localStorage.getItem("token")}` } });
    const groupNameById = (id) => groups.find(g => g.id === id)?.name || null;

    const fetchGroups = useCallback(async () => {
        try {
            const { data } = await axios.get(GROUPS_URL, authConfig());
            setGroups(data);
        } catch (err) {
            showError(err);
        }
    }, []);

    const saveGroup = async () => {
        const name = groupName.trim();
        if (!name) {
            Swal.fire({ icon: "warning", title: "Incomplete Form", text: "Group name is required." });
            return;
        }
        setGroupSaving(true);
        try {
            if (editingGroupId) {
                await axios.put(`${GROUPS_URL}${editingGroupId}/`, { name }, authConfig());
            } else {
                await axios.post(GROUPS_URL, { name }, authConfig());
            }
            setGroupName("");
            setEditingGroupId(null);
            await fetchGroups();
        } catch (err) {
            Swal.fire({ icon: "error", title: "Error", text: err.response?.data?.error || "Something went wrong." });
        } finally {
            setGroupSaving(false);
        }
    };

    const deleteGroup = (group) => {
        Swal.fire({
            title: "Delete group?",
            text: `"${group.name}" will be removed. Its categories are kept and become ungrouped.`,
            icon: "warning",
            showCancelButton: true,
            confirmButtonColor: "#3085d6",
            cancelButtonColor: "#d33",
            confirmButtonText: "Yes, delete it!",
        }).then(async (result) => {
            if (!result.isConfirmed) return;
            try {
                await axios.delete(`${GROUPS_URL}${group.id}/`, authConfig());
                if (groupFilter === String(group.id)) setGroupFilter("all");
                await Promise.all([fetchGroups(), fetchCategories()]);
            } catch (err) {
                Swal.fire({ icon: "error", title: "Error", text: err.response?.data?.error || "Something went wrong." });
            }
        });
    };


    const showError = (err) => {
        Swal.fire({
            icon: "error",
            title: "Error",
            text:
                err.response?.data?.detail ||
                err.response?.data?.message ||
                "Something went wrong.",
        });
    };

    const fetchCategories = useCallback(async () => {
        setLoading(true);

        try {
            const token = localStorage.getItem("token");
            const config = { headers: { Authorization: `Bearer ${token}` } };
            const { data } = await axios.get(API_URL, config);
            
            const userData = localStorage.getItem("user");
            const user = userData ? JSON.parse(userData) : null;
            
            // The backend already returns only global (NULL/empty company) + this user's company categories.
            // No extra filtering needed here — just display everything returned.
            let filteredCategories = data;
            
            // Sort categories in ascending order by name
            const sortedCategories = filteredCategories.sort((a, b) => 
                a.name.localeCompare(b.name)
            );
            setCategories(sortedCategories);
        } catch (err) {
            showError(err);
        } finally {
            setLoading(false);
        }
    }, []);


    useEffect(() => {
        const userData = localStorage.getItem("user");
        if (userData) {
            const user = JSON.parse(userData);
            setCurrentUser(user);
        }
        fetchCategories();
        fetchGroups();
    }, []);


    const handleChange = (e) => {
        setFormData({
            ...formData,
            [e.target.name]: e.target.value,
        });
    };

    const handleSubmit = async () => {
        if (loading) return;

        if (!formData.name.trim()) {
            Swal.fire({
                icon: "warning",
                title: "Incomplete Form",
                text: "Category name is required.",
            });
            return;
        }
        const payload = {
            ...formData,
            name: formData.name.trim(),
            default_time: formData.default_time !== '' && formData.default_time !== null && formData.default_time !== undefined
                ? parseInt(formData.default_time, 10)
                : null,
            repeatable: formData.repeatable ? 1 : 0,
            group_id: formData.group_id ? parseInt(formData.group_id, 10) : null,
        };
        
        // If HR or supervisor role, ensure company is set to their own company
        if (['hr', 'supervisor'].includes(currentUser?.role) && currentUser?.company) {
            payload.company = currentUser.company;
        }
        
        setSaving(true);

        try {
            const normalizeCompany = (value) => (value || "").trim().toLowerCase();
            const payloadCompany = (['hr', 'supervisor'].includes(currentUser?.role) && currentUser?.company)
                ? currentUser.company
                : payload.company;
            const duplicate = categories.some(
                (category) =>
                    category.name.toLowerCase() ===
                    formData.name.trim().toLowerCase() &&
                    normalizeCompany(category.company) === normalizeCompany(payloadCompany) &&
                    category.id !== editingId
            );

            if (duplicate) {
                Swal.fire({
                    icon: "warning",
                    title: "Duplicate Category",
                    text: "A category with this name already exists.",
                });
                return;
            }

            const token = localStorage.getItem("token");
            const config = { headers: { Authorization: `Bearer ${token}` } };

            if (editingId) {
                await axios.put(`${API_URL}${editingId}/`, payload, config);
            } else {
                await axios.post(API_URL, payload, config);
            }

            await fetchCategories();

            Swal.fire({
                icon: "success",
                title: "Success",
                text: editingId ? "Category updated successfully!" : "Category created successfully!",
                toast: true,
                position: "top-end",
                showConfirmButton: false,
                timer: 3000
            });

            setFormData(EMPTY_CATEGORY);
            setEditingId(null);

            // Close modal
            const closeModalBtn = document.getElementById('closeModal');
            if (closeModalBtn) closeModalBtn.click();
        } catch (err) {
            showError(err);
        } finally {
            setSaving(false);
        }
    };

    const editCategory = (category) => {
        setEditingId(category.id);
        setFormData({
            name: category.name,
            status: category.status,
            company: category.company || "",
            default_time: category.default_time !== null && category.default_time !== undefined ? category.default_time : "",
            repeatable: category.repeatable ? 1 : 0,
            group_id: category.group_id ? String(category.group_id) : "",
        });
    };

    const deleteCategory = async (id) => {
        Swal.fire({
            title: "Are you sure?",
            text: "You won't be able to revert this!",
            icon: "warning",
            showCancelButton: true,
            confirmButtonColor: "#3085d6",
            cancelButtonColor: "#d33",
            confirmButtonText: "Yes, delete it!",
        }).then(async (result) => {
            if (result.isConfirmed) {
                try {
                    const token = localStorage.getItem("token");
                    const config = { headers: { Authorization: `Bearer ${token}` } };
                    await axios.delete(`${API_URL}${id}/`, config);
                    await fetchCategories();
                    Swal.fire({
                        icon: "success",
                        title: "Deleted!",
                        text: "Category has been deleted.",
                        toast: true,
                        position: "top-end",
                        showConfirmButton: false,
                        timer: 3000
                    });
                } catch (err) {
                    showError(err);
                }
            }
        });
    };

    const columns = [
        {
            name: "Task Name",
            selector: row => row.name,
            sortable: true,
            wrap: true,      // Allows text to wrap to multiple lines
            grow: 3,
        },
        {
            name: "Group",
            selector: row => groupNameById(row.group_id) || "Ungrouped",
            sortable: true,
            wrap: true,
        },
        {
            name: "Status",
            cell: row => (
                <span className={`badge ${row.status === "active"
                    ? "bg-success"
                    : "bg-secondary"
                    }`}
                >
                    {row.status.toUpperCase()}
                </span>
            ),
            sortable: true,
        },
        {
            name: "Repeatable",
            cell: row => (
                <span className={`badge ${row.repeatable ? "bg-primary" : "bg-secondary"}`}>
                    {row.repeatable ? "YES" : "NO"}
                </span>
            ),
            sortable: true,
        },
        {
            name: "Standard Time",
            selector: row => row.default_time ? `${row.default_time} min${row.default_time > 1 ? 's' : ''}` : "-",
            sortable: true,
        },
        {
            name: "Created At",
            selector: row => new Intl.DateTimeFormat("en-US", {
                year: "numeric",
                month: "short",
                day: "numeric",
                timeZone: getTimezone()
            }).format(new Date(row.created_at)),
            sortable: true,
        },
        ...(currentUser?.role === 'admin' ? [{
            name: "Company",
            selector: row => row.company || '-',
            sortable: true,
        }] : []),
        {
            name: "Actions",
            cell: row => (
                <>
                    <button className="btn btn-primary btn-sm me-2" data-bs-toggle="modal" title="Edit Category" data-bs-target="#categoryModal" onClick={() => editCategory(row)}>
                        <i className="bi bi-pencil"></i>
                    </button>

                    <button className="btn btn-danger btn-sm" title="Delete Category" onClick={() => deleteCategory(row.id)} >
                        <i className="bi bi-trash"></i>
                    </button>
                </>
            ),
        },
    ];

    return (
        <div className="container mt-4">
            <div className="card shadow">
                <div className="card-header main-background text-white d-flex justify-content-between align-items-center">
                    <h3 className="mb-0">Task Category Management</h3>
                    <div className="d-flex gap-2">
                        <button className="btn btn-light" data-bs-toggle="modal" data-bs-target="#groupModal" onClick={() => {
                            setEditingGroupId(null);
                            setGroupName("");
                        }}
                        >
                            <i className="bi bi-collection"></i> Manage Groups
                        </button>
                        <button className="btn btn-success" data-bs-toggle="modal" data-bs-target="#categoryModal" onClick={() => {
                            setEditingId(null);
                            setFormData(EMPTY_CATEGORY);
                        }}
                        >
                            <i className="bi bi-plus"></i> Add Category
                        </button>
                    </div>
                </div>

                <div className="card-body">
                    <div className="d-flex gap-2 mb-3">
                        <input type="text" className="form-control" placeholder="Search category or company..."
                            value={search}
                            onChange={(e) => setSearch(e.target.value)}
                        />
                        <select className="form-select" style={{ maxWidth: "220px" }} value={groupFilter} onChange={(e) => setGroupFilter(e.target.value)} title="Filter by group">
                            <option value="all">All groups</option>
                            <option value="none">Ungrouped</option>
                            {groups.map(g => <option key={g.id} value={String(g.id)}>{g.name}</option>)}
                        </select>
                    </div>

                    <DataTable
                        columns={columns}
                        data={categories.filter((category) => {
                            const term = search.toLowerCase();
                            const matchesGroup = groupFilter === "all"
                                || (groupFilter === "none" ? !category.group_id : String(category.group_id) === groupFilter);
                            return matchesGroup && (category.name.toLowerCase().includes(term) ||
                                (category.company || "").toLowerCase().includes(term));
                        })}
                        pagination
                        highlightOnHover
                        striped
                        responsive
                        persistTableHead
                        noDataComponent="No categories found."
                        customStyles={customStyles}
                        progressPending={loading}
                        progressComponent={
                            <div className="py-3">
                                Loading categories...
                            </div>
                        }
                    />
                </div>
            </div>

            <div className="modal fade" id="categoryModal" tabIndex="-1">
                <div className="modal-dialog">
                    <div className="modal-content">
                        <div className="modal-header main-background text-white">
                            <h5 className="modal-title">
                                {editingId ? "Edit Category" : "Add Category"}
                            </h5>
                            <button type="button" className="btn-close" data-bs-dismiss="modal"></button>
                        </div>

                        <div className="modal-body">
                            <div className="mb-3">
                                <label className="form-label fw-semibold small text-muted mb-1">Category Name *</label>
                                <input className="form-control" name="name" placeholder="e.g. Commercial Auto Endorsement" value={formData.name} onChange={handleChange} required />
                            </div>

                            <div className="mb-3">
                                <label className="form-label fw-semibold small text-muted mb-1">Group (Optional)</label>
                                <select className="form-select" name="group_id" value={formData.group_id} onChange={handleChange}>
                                    <option value="">Ungrouped</option>
                                    {groups.filter(g => g.status === 'active' || String(g.id) === String(formData.group_id)).map(g => (
                                        <option key={g.id} value={String(g.id)}>{g.name}</option>
                                    ))}
                                </select>
                            </div>

                            <div className="mb-3">
                                <label className="form-label fw-semibold small text-muted mb-1">Standard Time / Duration (Minutes - Optional)</label>
                                <input
                                    type="number"
                                    min="0"
                                    step="1"
                                    className="form-control"
                                    name="default_time"
                                    placeholder="e.g. 30"
                                    value={formData.default_time || ''}
                                    onChange={handleChange}
                                />
                                <small className="text-muted fs-08">
                                    When selected on Daily Report, Time Spent will automatically default to this duration.
                                </small>
                            </div>

                            <div className="mb-3 form-check">
                                <input
                                    type="checkbox"
                                    className="form-check-input"
                                    id="repeatableCheck"
                                    checked={!!formData.repeatable}
                                    onChange={(e) => setFormData({ ...formData, repeatable: e.target.checked ? 1 : 0 })}
                                />
                                <label className="form-check-label fw-semibold small" htmlFor="repeatableCheck">
                                    Allow Duplicate
                                </label>
                                <div className="form-text fs-08">
                                    If checked, task can be submitted multiple times (e.g. duplicate tasks).
                                </div>
                            </div>

                            <div className="mb-3">
                                <label className="form-label fw-semibold small text-muted mb-1">Status</label>
                                <select className="form-select" name="status" value={formData.status} onChange={handleChange}>
                                    <option value="active">Active</option>
                                    <option value="inactive">Inactive</option>
                                </select>
                            </div>

                            {currentUser?.role === 'admin' && (
                                <div className="mb-3">
                                    <label className="form-label fw-semibold small text-muted mb-1">Company (Optional)</label>
                                    <input className="form-control" name="company" placeholder="Leave empty for all companies" value={formData.company} onChange={handleChange} />
                                </div>
                            )}
                        </div>

                        <div className="modal-footer">
                            <button className="btn btn-secondary" data-bs-dismiss="modal" id="closeModal">
                                Cancel
                            </button>

                            <button type="button" className="btn btn-primary" onClick={handleSubmit} disabled={loading}>
                                {loading
                                    ? "Saving..."
                                    : editingId
                                        ? "Update"
                                        : "Create"}
                            </button>
                        </div>
                    </div>
                </div>
            </div>

            <div className="modal fade" id="groupModal" tabIndex="-1">
                <div className="modal-dialog">
                    <div className="modal-content">
                        <div className="modal-header main-background text-white">
                            <h5 className="modal-title">Manage Groups</h5>
                            <button type="button" className="btn-close" data-bs-dismiss="modal"></button>
                        </div>
                        <div className="modal-body">
                            <div className="input-group mb-3">
                                <input
                                    className="form-control"
                                    placeholder="e.g. Accounting"
                                    value={groupName}
                                    onChange={(e) => setGroupName(e.target.value)}
                                    onKeyDown={(e) => { if (e.key === "Enter") saveGroup(); }}
                                />
                                <button type="button" className="btn btn-primary" onClick={saveGroup} disabled={groupSaving}>
                                    {editingGroupId ? "Update" : "Add"}
                                </button>
                                {editingGroupId && (
                                    <button type="button" className="btn btn-outline-secondary" onClick={() => { setEditingGroupId(null); setGroupName(""); }}>
                                        Cancel
                                    </button>
                                )}
                            </div>
                            {groups.length === 0 ? (
                                <p className="text-muted mb-0">No groups yet.</p>
                            ) : (
                                <ul className="list-group">
                                    {groups.map(g => (
                                        <li key={g.id} className="list-group-item d-flex justify-content-between align-items-center">
                                            <span>
                                                {g.name}
                                                <small className="text-muted ms-2">
                                                    {categories.filter(c => c.group_id === g.id).length} categories
                                                </small>
                                            </span>
                                            <span>
                                                <button className="btn btn-primary btn-sm me-2" title="Rename group" onClick={() => { setEditingGroupId(g.id); setGroupName(g.name); }}>
                                                    <i className="bi bi-pencil"></i>
                                                </button>
                                                <button className="btn btn-danger btn-sm" title="Delete group" onClick={() => deleteGroup(g)}>
                                                    <i className="bi bi-trash"></i>
                                                </button>
                                            </span>
                                        </li>
                                    ))}
                                </ul>
                            )}
                        </div>
                        <div className="modal-footer">
                            <button className="btn btn-secondary" data-bs-dismiss="modal">Close</button>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    );
};

export default ManageTaskCategory;


from util import retrieveSystemMatrix, update_system_matrix_to_reflect_dependency, assert_matrix_equal, determine_dependent_independent_state_mapping
from sympy import Matrix, symbols
import sympy as sp
from FormNetworkMatrix import Inductor, Capacitor, Element, Voltmeter, VoltageCurrentSource, Ammeter, Diode, ExternalSwitch
import numpy as np

import math





def test_retrieveSystemMatrix():

    # from the buck circut, switch on diode off
    #  Whenre there is no dependent state variable and output variable
    R1,L1,C1 = symbols("R1,L1,C1")
    m_columns = ['I_S1', 'V_D1', 'V_VM1-VR', 'V_VM2-Vin', 'I_AM1-IL', 'I_AM2-MOSFET', 'I_AM3-Resistor', 'V_L1', 'I_C1', 'I_L1', 'V_C1', 'V_S1', 'I_D1', 'I_VM1-VR', 'I_VM2-Vin', 'V_AM1-IL', 'V_AM2-MOSFET', 'V_AM3-Resistor', 'V_Vin']
    m = Matrix([
    [1, 0, 0, 0, 0, 0, 0, 0, 0,    -1,         0,    0, 1,    0, 0,    0,    0,          0,     0],
    [0, 1, 0, 0, 0, 0, 0, 0, 0,     0,         0,   -1, 0,    0, 0,    0,   -1,          0,     1],
    [0, 0, 1, 0, 0, 0, 0, 0, 0,     0,        -1,    0, 0,    0, 0,    0,    0,          0,     0],
    [0, 0, 0, 1, 0, 0, 0, 0, 0,     0,         0,    0, 0,    0, 0,    0,    0,          0,    -1],
    [0, 0, 0, 0, 1, 0, 0, 0, 0,    -1,         0,    0, 0,    0, 0,    0,    0,          0,     0],
    [0, 0, 0, 0, 0, 1, 0, 0, 0,    -1,         0,    0, 1,    0, 0,    0,    0,          0,     0],
    [0, 0, 0, 0, 0, 0, 1, 0, 0,     0,     -1/R1,    0, 0,    0, 0,    0,    0,       1/R1,     0],
    [0, 0, 0, 0, 0, 0, 0, 1, 0,     0,      1/L1, 1/L1, 0,    0, 0, 1/L1, 1/L1,          0, -1/L1],
    [0, 0, 0, 0, 0, 0, 0, 0, 1, -1/C1, 1/(C1*R1),    0, 0, 1/C1, 0,    0,    0, -1/(C1*R1),     0]])

    Q_expect = sp.eye(5,5)
    M0_expect = Matrix([[1,0 ],
                        [0,1]])

    
    C1_expect = -1* Matrix([[0,0],
                        [0,0],
                        [0,0],
                        [0,0],
                        [0,0]])
    C_expect = -1*Matrix([
                [0,        -1],
                [0,         0],
                [-1,         0],
                [-1,         0],
                [0,     -1/R1]])
    D_expect = -1*Matrix([
            [0],
            [-1],
            [0],
            [0],
            [0],
    ])
    A_expect =-1* Matrix([
        [0,      1/L1],
       [-1/C1, 1/(C1*R1)]
    ])
    
    B_expect = -1*Matrix([
        [-1/L1],
        [0]
        
    ])
    m, pivots = m.rref()

    s_labels_size = 2
    s_zero_label_size = 2
    u_label_size = 1
    x_hat_label_size = 2
    x_label_size = 2
    y_label_size = 5
    y_zero_label_size = 5
    capacitor_size = 1
    inductor_size = 1

    Q, C1_m, C, D, M0, A, B,  inconsistent_labels,M_offset_info  = (
        retrieveSystemMatrix(
            M=m,
            m_pivots =  pivots,
            m_labels = m_columns,
            s_labels_size = s_labels_size,
            y_labels_size = y_label_size,
            x_hat_labels_size = x_hat_label_size,
            x_labels_size = x_label_size,
            y_zero_labels_size = y_zero_label_size,
            s_zero_labels_size = s_zero_label_size,
            capacitor_size=capacitor_size,
            inductor_size=inductor_size,
            voltage_source_size = 1,
            current_source_size= 0,
            redundant_offset=0
        )
    )

    assert C1_m.equals(C1_expect)
    assert C.equals(C_expect)
    assert D.equals(D_expect)
    assert M0.equals(M0_expect)
    assert A.equals(A_expect)
    assert B.equals(B_expect)
    assert inconsistent_labels == []
    assert_matrix_equal(Q_expect, Q)

    #TODO: check C_sw, D_sw
    m_columns = [
        "I_S1",
        "I_D1",
        "V_VM1-VR",
        "V_VM2-Vin",
        "I_AM1-IL",
        "I_AM2-MOSFET",
        "I_AM3-Resistor",
        "V_L1",
        "I_C1",
        "I_L1",
        "V_C1",
        "V_S1",
        "V_D1",
        "I_VM1-VR",
        "I_VM2-Vin",
        "V_AM1-IL",
        "V_AM2-MOSFET",
        "V_AM3-Resistor",
        "V_Vin",
    ]
    m = Matrix([
    [1, 0, 0, 0, 0, -1, 0, 0, 0,     0,         0, 0,    0,    0, 0,    0, 0,          0,  0],
    [0, 1, 0, 0, 0,  1, 0, 0, 0,    -1,         0, 0,    0,    0, 0,    0, 0,          0,  0],
    [0, 0, 1, 0, 0,  0, 0, 0, 0,     0,        -1, 0,    0,    0, 0,    0, 0,          0,  0],
    [0, 0, 0, 1, 0,  0, 0, 0, 0,     0,         0, 0,    0,    0, 0,    0, 0,          0, -1],
    [0, 0, 0, 0, 1,  0, 0, 0, 0,    -1,         0, 0,    0,    0, 0,    0, 0,          0,  0],
    [0, 0, 0, 0, 0,  0, 1, 0, 0,     0,     -1/R1, 0,    0,    0, 0,    0, 0,       1/R1,  0],
    [0, 0, 0, 0, 0,  0, 0, 1, 0,     0,      1/L1, 0, 1/L1,    0, 0, 1/L1, 0,          0,  0],
    [0, 0, 0, 0, 0,  0, 0, 0, 1, -1/C1, 1/(C1*R1), 0,    0, 1/C1, 0,    0, 0, -1/(C1*R1),  0],
    [0, 0, 0, 0, 0,  0, 0, 0, 0,     0,         0, 1,   -1,    0, 0,    0, 1,          0, -1]])
    Q_expect = Matrix([
        [1,0,0,0,0],
        [0,1,0,0,0],
        [0,0,1,0,0],
        [0,0,0,0,1]
    ])
    M0_expect = Matrix([[1,0],
                        [0,1]])

    C1_expect = -Matrix([[0,0],
                        [0,0],
                        [0,0],
                        [0,0]])
    C_expect = -Matrix([
            [0,        -1],
            [0,         0],
            [-1,         0],
            [0,     -1/R1]
        
    ])
    D_expect = -Matrix([
        [0],
        [-1],
        [0],
        [0]
    ])    
    
    A_expect = -Matrix([
        [    0,      1/L1],
        [-1/C1, 1/(C1*R1)]
    ])
    B_expect = -Matrix([
        [0],
        [0]
    ])
    m, pivots = m.rref()
    # When there is dependent y output variable, but no dependent x variable
    Q, C1_m, C, D, M0, A, B, inconsistent_labels,M_offset_info  = (
        retrieveSystemMatrix(
            M=m,
            m_pivots =  pivots,
            m_labels = m_columns,
            s_labels_size = s_labels_size,
            y_labels_size = y_label_size,
            x_hat_labels_size = x_hat_label_size,
            x_labels_size = x_label_size,
            y_zero_labels_size = y_zero_label_size,
            s_zero_labels_size = s_zero_label_size,
            capacitor_size=capacitor_size,
            inductor_size=inductor_size,
            voltage_source_size = 1,
            current_source_size= 0,
            redundant_offset=0
        )
    )
    assert C1_m.equals(C1_expect)
    assert C.equals(C_expect)
    assert D.equals(D_expect)
    assert M0.equals(M0_expect)
    assert A.equals(A_expect)
    assert B.equals(B_expect)
    assert inconsistent_labels == ["I_AM2-MOSFET"]
    assert_matrix_equal(Q_expect, Q)




def test_determine_dependent_independent_state_mapping():
    # Test to see if the problem can correclty identify the dependent/indepndent state variables
    
    
    # In the given M0, A, it exist ambiguit of which row does "D4" variable belong to.
    # Although "D4" column is nonzero in both row 3 and 5, but it should be in row 3.
    
    
    
    M0 = Matrix([
        [1,0,1,0,0,0,0,0,0,0],
        [0,1,1,0,0,0,0,0,0,0],
        [0,0,0,1,0,0,0,0,0,0],
        [0,0,0,0,1,0,0,-1,-1,0],
        [0,0,0,0,0,1,0,-1,0,0],
        [0,0,0,0,0,0,1,0,-1,0],
        [0,0,0,0,0,0,0,0,0,1],
        [0,0,0,0,0,0,0,0,0,0],
        [0,0,0,0,0,0,0,0,0,0],
        [0,0,0,0,0,0,0,0,0,0],        
    ])
    A_raw = Matrix([
        [0,0,-0.01,0,0,0,0,0,0,-1],
        [0,0,-0.01,0,0,0,0,0,0,-1],
        [0,0,0,0,0,0,0,-1,1,0],
        [0,0,0,0,0,0,4,0,4,0],
        [0,0,0,-1,0,0,0,0,0,0],
        [0,0,0,1,0,0,0,0,0,0],
        [0,0,1,0,0,0,0,0,0,0],
        [-1,-1,1,0,0,0,0,0,0,0],
        [0,0,0,0,-1,0,-1,0,-1,0],
        [0,0,0,0,0,-1,1,-1,1,0],
    ])
    
    m_pivots = [0,1,3,4,5,6,9,10,14,15]
    u_label = ["Vin"]
    y_labels = ["VM1"]
    x_hat_labels = ["V_Lm","V_Lp","V_Lr", "V_Ls", "I_C1", "I_CD1","I_CD2", "I_CD3", "I_CD4", "I_Cr"]
    x_hat_col_offset_in_m_pivots = 0
    
    
    independent_state_row_col_map,dependent_state_row_col_map,  \
            sys_A_row_idx_map, sys_A_col_idx_map, ind_dep_A_row_idx_map, ind_dep_A_col_idx_map, final_sys_A_row_idx_map, final_sys_A_col_idx_map,\
                sys_B_row_idx_map,sys_B_col_idx_map,ind_dep_B_row_idx_map,ind_dep_B_col_idx_map, final_sys_B_row_idx_map, final_sys_B_col_idx_map,\
                    sys_C_row_idx_map,sys_C_col_idx_map,ind_dep_C_row_idx_map,ind_dep_C_col_idx_map, final_sys_C_row_idx_map, final_sys_C_col_idx_map =  determine_dependent_independent_state_mapping(
                        M0_I=M0,
                        A_raw=A_raw,
                        m_pivots=m_pivots,
                        u_labels=u_label,
                        y_labels=y_labels,
                        x_hat_labels=x_hat_labels,
                        x_hat_col_offset_in_m_pivots=x_hat_col_offset_in_m_pivots
                    )

    
    independent_state_row_col_expect = {"V_Ls":[2,3], "I_Cr":[6,9],"V_Lr":[0,2], "V_Lp":[1,1], "I_CD4":[3,8], "I_CD3":[4,7], "I_CD2":[5,6]}
    dependent_state_row_col_expect = {"V_Lm":[7,0], "I_C1":[8,4], "I_CD1":[9,5]}
    
    assert independent_state_row_col_map == independent_state_row_col_expect
    assert dependent_state_row_col_expect == dependent_state_row_col_map
